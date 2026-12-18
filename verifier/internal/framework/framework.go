// SPDX-FileCopyrightText: Copyright 2026 The Policy Labs Project Contributors
// SPDX-License-Identifier: Apache-2.0

// Package framework reads the definition of a framework for what the
// dashboard shows of it: the names of the framework, of its profiles and
// of its classes. A compliance report says which definition the subject
// was checked against, by where it is published and its digest, and names
// its parts by their ids alone.
package framework

import (
	"context"
	"errors"
	"fmt"
	"net/url"

	"github.com/policylabs/compliance"
	"github.com/policylabs/compliance/loader"
)

// ErrLocation is the error of a definition that is not where the page can
// fetch it from.
var ErrLocation = errors.New("the definition is not at an https address")

// Names is what a definition calls a framework and its parts.
type Names struct {
	// Title and Description are those of the framework.
	Title       string `json:"title,omitempty"`
	Description string `json:"description,omitempty"`

	// Profiles are the profiles of the framework.
	Profiles []Name `json:"profiles,omitempty"`

	// Classes are the classes of the framework. The id of each is as a
	// report writes the class of a control: for a class nested in others,
	// the ids of all of them from the top, joined with dashes.
	Classes []Name `json:"classes,omitempty"`

	// Changed is set when the definition is not the one the digests say:
	// it changed since the subject was checked against it, and may no
	// longer say what it said then. It is never set when there are no
	// digests to compare.
	Changed bool `json:"changed,omitempty"`
}

// Name is what a definition calls one of its parts.
type Name struct {
	ID          string `json:"id"`
	Title       string `json:"title,omitempty"`
	Description string `json:"description,omitempty"`
}

// Load fetches the definition published at a URI and returns its names.
// The digests are those of the definition a report was done against, by
// algorithm: they tell if what is at the URI still is that definition.
func Load(ctx context.Context, uri string, digests map[string]string, opts ...loader.Option) (*Names, error) {
	if err := checkLocation(uri); err != nil {
		return nil, err
	}
	fw, err := loader.Load(ctx, uri, opts...)
	if err != nil {
		return nil, fmt.Errorf("reading the definition: %w", err)
	}
	return names(fw, digests), nil
}

// checkLocation refuses what is not an https address. Plain http is taken
// from the machine itself only, to try the dashboard out.
func checkLocation(uri string) error {
	u, err := url.Parse(uri)
	if err != nil {
		return ErrLocation
	}
	local := u.Hostname() == "localhost" || u.Hostname() == "127.0.0.1"
	if u.Scheme == "https" || (u.Scheme == "http" && local) {
		return nil
	}
	return ErrLocation
}

func names(fw *compliance.Framework, digests map[string]string) *Names {
	ret := &Names{
		Title:       fw.Title,
		Description: fw.Description,
		Changed:     changed(fw.Definition, digests),
	}
	for _, p := range fw.Profiles {
		ret.Profiles = append(ret.Profiles, Name{ID: p.ID, Title: p.Title, Description: p.Description})
	}
	for _, c := range fw.Classes {
		ret.Classes = append(ret.Classes, Name{ID: fw.ClassLabel(c.ID), Title: c.Title, Description: c.Description})
	}
	return ret
}

// changed tells if a definition is not the one some digests are of. It
// compares the algorithms both have, and is false when they share none.
func changed(def *compliance.Definition, digests map[string]string) bool {
	if def == nil {
		return false
	}
	for algo, value := range digests {
		if got, ok := def.Digest[algo]; ok && got != value {
			return true
		}
	}
	return false
}
