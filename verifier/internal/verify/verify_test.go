// SPDX-FileCopyrightText: Copyright 2026 The Policy Labs Project Contributors
// SPDX-License-Identifier: Apache-2.0

package verify

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/require"
)

func read(t *testing.T, name string) []byte {
	t.Helper()
	data, err := os.ReadFile(filepath.Join("testdata", name))
	require.NoError(t, err)
	return data
}

// statement is what the tests read of a result's statement.
type statement struct {
	PredicateType string `json:"predicateType"`
	Subject       []struct {
		Name string `json:"name"`
		URI  string `json:"uri"`
	} `json:"subject"`
}

func statementOf(t *testing.T, result *Result) *statement {
	t.Helper()
	s := &statement{}
	require.NoError(t, json.Unmarshal(result.Statement, s))
	return s
}

// The bundle is the build provenance of the release binaries of
// github.com/cli/cli, signed keyless by the workflow that built them, as
// GitHub's attestation store serves it.
func TestAttestationVerified(t *testing.T) {
	t.Parallel()
	result, err := Attestation(read(t, "workflow.bundle.json"))
	require.NoError(t, err)

	require.Equal(t, StatusVerified, result.Status)
	require.Empty(t, result.Reason)
	require.Equal(t, []Signer{{
		Kind:       "sigstore",
		Identity:   "https://github.com/cli/cli/.github/workflows/deployment.yml@refs/heads/trunk",
		Issuer:     "https://token.actions.githubusercontent.com",
		Repository: "https://github.com/cli/cli",
	}}, result.Signers)

	s := statementOf(t, result)
	require.Equal(t, "https://slsa.dev/provenance/v1", s.PredicateType)
	require.Equal(t, "gh_2.108.0_linux_386.deb", s.Subject[0].Name)
}

// The same bundle with another statement in it: the signature is not of
// what it carries.
func TestAttestationTampered(t *testing.T) {
	t.Parallel()
	result, err := Attestation(read(t, "tampered.bundle.json"))
	require.NoError(t, err)

	require.Equal(t, StatusFailed, result.Status)
	require.NotEmpty(t, result.Reason)
	require.Empty(t, result.Signers)
	require.Equal(t, "tampered", statementOf(t, result).Subject[0].Name)
}

func TestAttestationUnsigned(t *testing.T) {
	t.Parallel()
	data := read(t, "unsigned.intoto.json")
	result, err := Attestation(data)
	require.NoError(t, err)

	require.Equal(t, StatusUnsigned, result.Status)
	require.Empty(t, result.Signers)
	require.JSONEq(t, string(data), string(result.Statement))
}

func TestAttestationNotOne(t *testing.T) {
	t.Parallel()
	for name, data := range map[string]string{
		"not json":      "nope",
		"other json":    `{"hello": "world"}`,
		"empty":         "",
		"half a bundle": `{"mediaType": "application/vnd.dev.sigstore.bundle.v0.3+json"}`,
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			result, err := Attestation([]byte(data))
			require.Error(t, err)
			require.Nil(t, result)
		})
	}
}

// A result always lists its signers, so the page can read the list
// without checking for it.
func TestResultJSON(t *testing.T) {
	t.Parallel()
	result, err := Attestation(read(t, "unsigned.intoto.json"))
	require.NoError(t, err)
	out, err := json.Marshal(result)
	require.NoError(t, err)
	require.Contains(t, string(out), `"signers":[]`)
	require.NotContains(t, string(out), `"reason"`)
}
