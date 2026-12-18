// SPDX-FileCopyrightText: Copyright 2026 The Policy Labs Project Contributors
// SPDX-License-Identifier: Apache-2.0

package framework

import (
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"

	"github.com/stretchr/testify/require"
)

// serve publishes the definition of the test framework and returns where
// it is and its digest.
func serve(t *testing.T) (uri, digest string) {
	t.Helper()
	data, err := os.ReadFile("testdata/catalog.gemara.yaml")
	require.NoError(t, err)

	mux := http.NewServeMux()
	mux.HandleFunc("/catalog.yaml", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write(data) //nolint:errcheck // a test server
	})
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)

	sum := sha256.Sum256(data)
	return srv.URL + "/catalog.yaml", hex.EncodeToString(sum[:])
}

func TestLoad(t *testing.T) {
	t.Parallel()
	uri, digest := serve(t)

	got, err := Load(t.Context(), uri, map[string]string{"sha256": digest})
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
	uri, digest := serve(t)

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
			got, err := Load(t.Context(), uri, tc.digests)
			require.NoError(t, err)
			require.Equal(t, tc.changed, got.Changed)
			require.Equal(t, "Test Framework", got.Title)
		})
	}
}

func TestLoadErrors(t *testing.T) {
	t.Parallel()
	uri, _ := serve(t)

	for _, location := range []string{
		"", "testdata/catalog.gemara.yaml", "file:///etc/passwd", "http://example.com/catalog.yaml", "git+https://example.com/repo", "://",
	} {
		_, err := Load(t.Context(), location, nil)
		require.ErrorIs(t, err, ErrLocation, location)
	}

	// Nothing there, and something that is no definition.
	_, err := Load(t.Context(), uri+".missing", nil)
	require.ErrorContains(t, err, "reading the definition")
}
