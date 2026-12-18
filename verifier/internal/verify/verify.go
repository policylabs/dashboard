// SPDX-FileCopyrightText: Copyright 2026 The Policy Labs Project Contributors
// SPDX-License-Identifier: Apache-2.0

// Package verify checks the signature of an attestation and tells who
// signed it. It is what the dashboard runs in the browser, compiled to
// WebAssembly.
//
// The dashboard is a viewer: it enforces no policy on who may sign. Any
// signer whose signature verifies is reported, for the reader to judge.
package verify

import (
	"encoding/json"
	"errors"
	"fmt"

	"github.com/policylabs/signer"
	api "github.com/policylabs/signer/api/v1"
	"github.com/policylabs/signer/options"
)

// The statuses of a result. They are those of the signer library.
const (
	// StatusVerified is that of a statement whose signatures verify.
	// Its signers are named.
	StatusVerified = "VERIFIED"

	// StatusFailed is that of a statement signed with signatures that do
	// not verify: it is not what was signed.
	StatusFailed = "FAILED"

	// StatusUnverifiable is that of a signed statement there is nothing
	// to check the signatures with: a key that was not handed over, a
	// certificate from an authority that is not trusted.
	StatusUnverifiable = "UNVERIFIABLE"

	// StatusUnsigned is that of a statement with no signature.
	StatusUnsigned = "UNSIGNED"
)

const statementPayloadType = "application/vnd.in-toto+json"

// Result is what verifying an attestation concludes.
type Result struct {
	// Status is one of the Status constants.
	Status string `json:"status"`

	// Reason says why the signatures did not verify. Empty when they did.
	Reason string `json:"reason,omitempty"`

	// Signers are the identities whose signatures verified. Empty unless
	// the status is VERIFIED.
	Signers []Signer `json:"signers"`

	// Statement is the in-toto statement the attestation carries, as it
	// was signed. Only one that is VERIFIED is known to be what the
	// signers signed.
	Statement json.RawMessage `json:"statement"`
}

// Signer is an identity that signed an attestation.
type Signer struct {
	// Kind is how the signer is identified: sigstore, key, spiffe or x509.
	Kind string `json:"kind"`

	// Identity names the signer: the subject of a sigstore certificate
	// (an email, the URI of a workflow), the id of a key, a SPIFFE ID or
	// the name in an X.509 certificate.
	Identity string `json:"identity"`

	// Issuer is who vouches for a sigstore identity: the OIDC provider
	// the signer authenticated with.
	Issuer string `json:"issuer,omitempty"`

	// Repository is the source repository a sigstore certificate was
	// issued for, when it names one.
	Repository string `json:"repository,omitempty"`
}

// Attestation verifies an attestation in any of the forms it is published
// in: a sigstore bundle, a DSSE envelope or a bare in-toto statement.
//
// A statement that is unsigned, or whose signatures do not verify, is not
// an error: it is returned with the corresponding status. An error means
// the data is not an attestation, or nothing could be concluded about it.
func Attestation(data []byte) (*Result, error) {
	artifact, err := signer.ParseArtifact(data)
	if err != nil {
		if isStatement(data) {
			return &Result{Status: StatusUnsigned, Signers: []Signer{}, Statement: data}, nil
		}
		return nil, fmt.Errorf("not an attestation: %w", err)
	}

	statement, err := payload(artifact)
	if err != nil {
		return nil, err
	}

	verification, err := signer.NewVerifier().VerifyStatement(
		artifact, options.WithSkipIdentityCheck(true),
	)
	if err != nil {
		return nil, fmt.Errorf("verifying the attestation: %w", err)
	}

	sig := verification.GetSignature()
	result := &Result{
		Status:    sig.GetStatus().String(),
		Reason:    sig.GetError(),
		Signers:   []Signer{},
		Statement: statement,
	}
	if sig.GetStatus() == api.VerificationStatus_VERIFIED {
		for _, id := range sig.GetIdentities() {
			result.Signers = append(result.Signers, signerOf(id))
		}
	}
	return result, nil
}

// payload returns the statement a signed artifact carries.
func payload(artifact signer.SignedArtifact) (json.RawMessage, error) {
	var payloadType string
	var data []byte
	switch a := artifact.(type) {
	case *signer.BundleArtifact:
		envelope := a.Bundle.GetDsseEnvelope()
		if envelope == nil {
			return nil, errors.New("the bundle signs a message, not an attestation")
		}
		payloadType, data = envelope.GetPayloadType(), envelope.GetPayload()
	case *signer.EnvelopeArtifact:
		payloadType, data = a.Envelope.GetPayloadType(), a.Envelope.GetPayload()
	default:
		return nil, fmt.Errorf("unsupported signed artifact kind %q", artifact.Kind())
	}
	if payloadType != statementPayloadType {
		return nil, fmt.Errorf("the signed payload is not an in-toto statement but %q", payloadType)
	}
	if !isStatement(data) {
		return nil, errors.New("the signed payload is not an in-toto statement")
	}
	return data, nil
}

// isStatement tells if data is an in-toto statement, by its shape.
func isStatement(data []byte) bool {
	var statement struct {
		Type          string `json:"_type"`
		PredicateType string `json:"predicateType"`
	}
	if err := json.Unmarshal(data, &statement); err != nil {
		return false
	}
	return statement.Type != "" && statement.PredicateType != ""
}

// signerOf describes an identity for a reader.
func signerOf(id *api.Identity) Signer {
	switch {
	case id.GetSigstore() != nil:
		s := id.GetSigstore()
		return Signer{
			Kind:       "sigstore",
			Identity:   s.GetIdentity(),
			Issuer:     s.GetIssuer(),
			Repository: s.GetSourceRepositoryUri(),
		}
	case id.GetKey() != nil:
		k := id.GetKey()
		identity := k.GetId()
		if identity == "" {
			identity = k.GetSigningFingerprint()
		}
		return Signer{Kind: "key", Identity: identity}
	case id.GetSpiffe() != nil:
		return Signer{Kind: "spiffe", Identity: id.GetSpiffe().GetSvid()}
	case id.GetX509() != nil:
		return Signer{Kind: "x509", Identity: id.GetX509().GetName()}
	default:
		return Signer{Kind: "unknown", Identity: id.GetId()}
	}
}
