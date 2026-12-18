// SPDX-FileCopyrightText: Copyright 2026 The Policy Labs Project Contributors
// SPDX-License-Identifier: Apache-2.0

//go:build js && wasm

// The verifier is the part of the dashboard written in Go: what checks
// signatures and reads framework definitions with the libraries that do.
// It is compiled to WebAssembly and loaded by the page, where it defines
// two functions:
//
//	verifyAttestation(data: string): Promise<string>
//
// takes an attestation (a sigstore bundle, a DSSE envelope or a bare
// in-toto statement, as JSON) and resolves to the JSON of a verify.Result.
// It rejects with a message when the data is not an attestation.
//
//	loadFramework(uri: string, digests: string): Promise<string>
//
// takes where the definition of a framework is published and the digests
// a report gives of it, as the JSON of an object by algorithm. It fetches
// the definition and resolves to the JSON of a framework.Names. It rejects
// with a message when the definition cannot be read.
package main

import (
	"context"
	"encoding/json"
	"syscall/js"

	"github.com/policylabs/dashboard/verifier/internal/framework"
	"github.com/policylabs/dashboard/verifier/internal/verify"
)

func main() {
	js.Global().Set("verifyAttestation", promised("verifyAttestation", 1, func(args []string) (any, error) {
		return verify.Attestation([]byte(args[0]))
	}))
	js.Global().Set("loadFramework", promised("loadFramework", 2, func(args []string) (any, error) {
		digests := map[string]string{}
		if args[1] != "" {
			if err := json.Unmarshal([]byte(args[1]), &digests); err != nil {
				return nil, err
			}
		}
		return framework.Load(context.Background(), args[0], digests)
	}))
	// Keep the program alive: the page calls the functions for as long as
	// it is open.
	select {}
}

// promised returns a function for the page that takes a number of strings
// and returns a promise of the JSON of what fn returns, rejected with the
// message of its error.
func promised(name string, arity int, fn func(args []string) (any, error)) js.Func {
	return js.FuncOf(func(_ js.Value, args []js.Value) any {
		return js.Global().Get("Promise").New(js.FuncOf(func(_ js.Value, settle []js.Value) any {
			resolve, reject := settle[0], settle[1]
			if len(args) != arity {
				reject.Invoke(name + " was not given what it takes")
				return nil
			}
			texts := make([]string, len(args))
			for i, arg := range args {
				if arg.Type() != js.TypeString {
					reject.Invoke(name + " takes strings")
					return nil
				}
				texts[i] = arg.String()
			}

			// The work may fetch from the network, and a call from
			// JavaScript must not block the event loop that would answer it.
			go func() {
				result, err := fn(texts)
				if err != nil {
					reject.Invoke(err.Error())
					return
				}
				out, err := json.Marshal(result)
				if err != nil {
					reject.Invoke(err.Error())
					return
				}
				resolve.Invoke(string(out))
			}()
			return nil
		}))
	})
}
