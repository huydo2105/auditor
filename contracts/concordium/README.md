# Concordium contracts

This directory contains Rust (`concordium-std`) smart contracts for the bounty escrow system on Testnet.

## Bounty Escrow Contract

A human-gated escrow contract for bounty payments with the following features:

- Team deposits funds into escrow
- Release requires team signature and optionally an arbiter
- Must reference an anchored receipt and triage decision
- Supports dispute, timeout refund, and arbiter resolution
- Never pays out automatically on a `reproduced` verdict

### Contract Structure

- `src/` - Contract source code
- `tests/` - Unit and integration tests
- `examples/` - Example usage and deployment scripts

### Testing

Run all tests:
```bash
cargo concordium test --testdir tests/
