// SPDX-FileCopyrightText: Copyright 2026 The Policy Labs Project Contributors
// SPDX-License-Identifier: Apache-2.0

// What changes between copies of the dashboard.

// PROXY_URL is the address of the CORS proxy (../proxy) this copy reads
// GitHub releases and stored attestations through, without a path. The
// proxy answers the sites it was deployed for, so a copy served from
// somewhere else needs its own. With none, reports are only loaded from
// addresses that let other sites read them.
export const PROXY_URL = "https://dashboard-proxy.policylabs.workers.dev";
