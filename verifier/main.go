// SPDX-FileCopyrightText: Copyright 2026 The Policy Labs Project Contributors
// SPDX-License-Identifier: Apache-2.0

//go:build js && wasm

// The verifier is the part of the dashboard that checks signatures. It is
// compiled to WebAssembly and loaded by the page, where it defines one
// function:
//
//	verifyAttestation(data: string): Promise<string>
//
// It takes an attestation (a sigstore bundle, a DSSE envelope or a bare
// in-toto statement, as JSON) and resolves to the JSON of a verify.Result.
// It rejects with a message when the data is not an attestation.
package main

import (
	"encoding/json"
	"syscall/js"

	"github.com/policylabs/dashboard/verifier/internal/verify"
)

func main() {
	js.Global().Set("verifyAttestation", js.FuncOf(verifyAttestation))
	// Keep the program alive: the page calls the function for as long as
	// it is open.
	select {}
}

func verifyAttestation(_ js.Value, args []js.Value) any {
	return js.Global().Get("Promise").New(js.FuncOf(func(_ js.Value, settle []js.Value) any {
		resolve, reject := settle[0], settle[1]
		if len(args) != 1 || args[0].Type() != js.TypeString {
			reject.Invoke("verifyAttestation takes the attestation as a string")
			return nil
		}
		data := []byte(args[0].String())

		// Verifying may fetch trust material, and a call from JavaScript
		// must not block the event loop that would answer it.
		go func() {
			result, err := verify.Attestation(data)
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
}
