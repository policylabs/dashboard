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
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/policylabs/compliance"
	"github.com/policylabs/compliance/importers/gemara"
	"github.com/policylabs/compliance/loader"
)

const (
	// maxParts is how many files a definition can be split over. A
	// report says which they are, and it does not get to make its reader
	// fetch without end.
	maxParts = 64

	// maxPartSize is the size, in bytes, one of them can have.
	maxPartSize = 4 << 20

	fetchTimeout = 30 * time.Second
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

// Definition is a document a report says a framework was read from: where
// it is published and its digests, by algorithm.
type Definition struct {
	URI    string            `json:"uri,omitempty"`
	Digest map[string]string `json:"digest,omitempty"`

	// Imports are the documents a report says the definition was put
	// together from.
	Imports []*Definition `json:"imports,omitempty"`
}

// Load fetches the definition a report names and returns its names. The
// digests of the report tell if what is published still is the definition
// the subject was checked against.
//
// A definition is one document, or a gemara catalog split over the files
// of a directory. The second is known by its imports: the files are those
// published directly under the definition. They are fetched and put
// together, and the definition itself, a directory, is not.
func Load(ctx context.Context, def *Definition) (*Names, error) {
	if def == nil {
		return nil, ErrLocation
	}
	if err := checkLocation(def.URI); err != nil {
		return nil, err
	}

	if files := parts(def); len(files) > 0 {
		return loadParts(ctx, def, files)
	}

	fw, err := loader.Load(ctx, def.URI)
	if err != nil {
		return nil, fmt.Errorf("reading the definition: %w", err)
	}
	return names(fw, changed(fw.Definition, def.Digest)), nil
}

// parts returns the imports of a definition that are its files: those one
// name below where it is published. The others are documents it builds
// on, which name nothing of this framework.
func parts(def *Definition) []*Definition {
	dir, err := url.Parse(def.URI)
	if err != nil {
		return nil
	}
	base := strings.TrimSuffix(dir.Path, "/") + "/"

	var ret []*Definition
	for _, imported := range def.Imports {
		if imported == nil {
			continue
		}
		u, err := url.Parse(imported.URI)
		if err != nil || u.Scheme != dir.Scheme || u.Host != dir.Host {
			continue
		}
		name, under := strings.CutPrefix(u.Path, base)
		if under && name != "" && !strings.Contains(name, "/") {
			ret = append(ret, imported)
		}
	}
	return ret
}

// loadParts fetches the files of a split catalog and reads the framework
// they define.
func loadParts(ctx context.Context, def *Definition, files []*Definition) (*Names, error) {
	if len(files) > maxParts {
		return nil, fmt.Errorf("the definition is split over %d files, more than the %d that are read", len(files), maxParts)
	}

	ctx, cancel := context.WithTimeout(ctx, fetchTimeout)
	defer cancel()

	data := make([][]byte, len(files))
	errs := make([]error, len(files))
	var wg sync.WaitGroup
	for i, file := range files {
		wg.Go(func() {
			data[i], errs[i] = fetch(ctx, file.URI)
		})
	}
	wg.Wait()
	if err := errors.Join(errs...); err != nil {
		return nil, fmt.Errorf("reading the definition: %w", err)
	}

	fw, err := gemara.ParseParts(data, gemara.WithURI(def.URI))
	if err != nil {
		return nil, fmt.Errorf("reading the definition: %w", err)
	}

	// Any file that is not what the report says changed the definition
	differs := false
	for i, file := range files {
		sum := sha256.Sum256(data[i])
		if want, ok := file.Digest["sha256"]; ok && want != hex.EncodeToString(sum[:]) {
			differs = true
		}
	}
	return names(fw, differs), nil
}

// fetch reads the document at an address.
func fetch(ctx context.Context, uri string) ([]byte, error) {
	if err := checkLocation(uri); err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, uri, http.NoBody)
	if err != nil {
		return nil, err
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close() //nolint:errcheck // nothing to do about it

	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("fetching %s answered %s", uri, res.Status)
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, maxPartSize+1))
	if err != nil {
		return nil, err
	}
	if len(data) > maxPartSize {
		return nil, fmt.Errorf("%s is larger than the %d bytes that are read", uri, maxPartSize)
	}
	return data, nil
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

func names(fw *compliance.Framework, differs bool) *Names {
	ret := &Names{
		Title:       fw.Title,
		Description: fw.Description,
		Changed:     differs,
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
