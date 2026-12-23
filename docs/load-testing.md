# Load Testing for CR Sports

## Running the Load Tests

To run the load tests, you can use the following npm scripts:

- `npm run load:test:approve` - Runs the approval load test.
- `npm run load:test:issue` - Runs the ticket issuance load test.
- `npm run load:test:all` - Runs both the approval and ticket issuance load tests.

### Metrics to Measure

- Response time (p95)
- Throughput (requests per second)
- Error rate

### Prerequisites

- Ensure that the local development server is running on http://localhost:3000.
- Install artillery globally: `npm install -g artillery`
- Obtain a valid JWT token from a seeded admin user (e.g., by logging in to the application and extracting the token from browser storage or API responses).
- Set the JWT token as an environment variable: `set JWT_TOKEN=your_token_here` (Windows) or `export JWT_TOKEN=your_token_here` (macOS/Linux).

### Example Command

```sh
npm run load:test:all
```

This will run both the approval and ticket issuance load tests and output the metrics to the console.

### Baseline Metrics Recording

After running the tests, record the following baseline metrics in this document:

| Test | Response Time (p95) | Throughput (req/sec) | Error Rate |
|------|---------------------|----------------------|------------|
| Approval | | | |
| Ticket Issuance | | | |

**Note**: These baselines should be established against the local development server before deploying to production.