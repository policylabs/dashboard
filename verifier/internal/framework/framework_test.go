// SPDX-FileCopyrightText: Copyright 2026 The Policy Labs Project Contributors
// SPDX-License-Identifier: Apache-2.0

package framework

import (
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/require"
)

// The files the test framework is split over.
var splitFiles = []string{"TEST-AC.yaml", "TEST-BR.yml", "metadata.yaml"}

// serve publishes the test framework, as one document at /catalog.yaml
// and split over the files of /split/, and returns where the server is.
func serve(t *testing.T) string {
	t.Helper()
	mux := http.NewServeMux()
	mux.HandleFunc("/catalog.yaml", func(w http.ResponseWriter, r *http.Request) {
		http.ServeFile(w, r, "testdata/catalog.gemara.yaml")
	})
	mux.Handle("/split/", http.StripPrefix("/split/", http.FileServer(http.Dir("testdata/split"))))
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	return srv.URL
}

// digestOf returns the digests of a file of the test data.
func digestOf(t *testing.T, path string) map[string]string {
	t.Helper()
	data, err := os.ReadFile(filepath.Join("testdata", path))
	require.NoError(t, err)
	sum := sha256.Sum256(data)
	return map[string]string{"sha256": hex.EncodeToString(sum[:])}
}

// split returns the definition of the split framework as a report has it.
func split(t *testing.T, dir string) *Definition {
	t.Helper()
	def := &Definition{URI: dir}
	for _, name := range splitFiles {
		def.Imports = append(def.Imports, &Definition{URI: dir + "/" + name, Digest: digestOf(t, "split/"+name)})
	}
	return def
}

func TestLoad(t *testing.T) {
	t.Parallel()
	base := serve(t)

	got, err := Load(t.Context(), &Definition{URI: base + "/catalog.yaml", Digest: digestOf(t, "catalog.gemara.yaml")})
	require.NoError(t, err)

	require.Equal(t, "Test Framework", got.Title)
	require.Equal(t, "A framework to test the importer with.", got.Description)
	require.Equal(t, []Name{
		{ID: "maturity-1", Title: "Maturity Level 1", Description: "for any project"},
		{ID: "maturity-2", Title: "Maturity Level 2", Description: "for projects with users"},
	}, got.Profiles)
	require.Equal(t, []Name{{ID: "AC", Title: "Access Control", Description: "Who may do what."}}, got.Classes)
	require.False(t, got.Changed)
}

func TestLoadChanged(t *testing.T) {
	t.Parallel()
	base := serve(t)
	digest := digestOf(t, "catalog.gemara.yaml")["sha256"]

	for name, tc := range map[string]struct {
		digests map[string]string
		changed bool
	}{
		"another definition":  {map[string]string{"sha256": "00"}, true},
		"one digest differs":  {map[string]string{"sha256": digest, "sha512": "00"}, false},
		"nothing to compare":  {nil, false},
		"no shared algorithm": {map[string]string{"sha512": "00"}, false},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			got, err := Load(t.Context(), &Definition{URI: base + "/catalog.yaml", Digest: tc.digests})
			require.NoError(t, err)
			require.Equal(t, tc.changed, got.Changed)
			require.Equal(t, "Test Framework", got.Title)
		})
	}
}

// A catalog split over a directory is read from its files, which the
// report lists as the imports of the definition.
func TestLoadSplit(t *testing.T) {
	t.Parallel()
	base := serve(t)

	for _, dir := range []string{base + "/split", base + "/split/"} {
		def := split(t, base+"/split")
		def.URI = dir
		// What the catalog builds on is not one of its files: neither a
		// document elsewhere, nor one further down, nor one beside it.
		def.Imports = append(def.Imports,
			&Definition{URI: "https://example.com/guide"},
			&Definition{URI: base + "/split/nested/other.yaml"},
			&Definition{URI: base + "/catalog.yaml"},
			&Definition{Digest: map[string]string{"sha256": "00"}},
			nil,
		)

		got, err := Load(t.Context(), def)
		require.NoError(t, err)
		require.Equal(t, "Test Framework", got.Title)
		require.Len(t, got.Profiles, 2)
		require.Equal(t, []string{"AC", "BR"}, []string{got.Classes[0].ID, got.Classes[1].ID})
		require.Equal(t, "Build and Release", got.Classes[1].Title)
		require.False(t, got.Changed)
	}

	// A file that is not what the report says
	def := split(t, base+"/split")
	def.Imports[1].Digest = map[string]string{"sha256": "00"}
	got, err := Load(t.Context(), def)
	require.NoError(t, err)
	require.True(t, got.Changed)
	require.Equal(t, "Test Framework", got.Title)

	// A file that is not there
	def = split(t, base+"/split")
	def.Imports = append(def.Imports, &Definition{URI: base + "/split/missing.yaml"})
	_, err = Load(t.Context(), def)
	require.ErrorContains(t, err, "missing.yaml answered 404")

	// More files than are read
	def = split(t, base+"/split")
	for range maxParts {
		def.Imports = append(def.Imports, def.Imports[0])
	}
	_, err = Load(t.Context(), def)
	require.ErrorContains(t, err, "more than")
}

func TestLoadErrors(t *testing.T) {
	t.Parallel()
	base := serve(t)

	_, err := Load(t.Context(), nil)
	require.ErrorIs(t, err, ErrLocation)
	for _, location := range []string{
		"", "testdata/catalog.gemara.yaml", "file:///etc/passwd", "http://example.com/catalog.yaml", "git+https://example.com/repo", "://",
	} {
		_, err := Load(t.Context(), &Definition{URI: location})
		require.ErrorIs(t, err, ErrLocation, location)
	}

	// Nothing there, and a directory with no files listed
	_, err = Load(t.Context(), &Definition{URI: base + "/missing.yaml"})
	require.ErrorContains(t, err, "reading the definition")
	_, err = Load(t.Context(), &Definition{URI: base + "/split/"})
	require.ErrorContains(t, err, "reading the definition")
}
