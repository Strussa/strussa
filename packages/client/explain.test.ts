import test from "node:test";
import assert from "node:assert/strict";
import { explain, ProgramError } from "./index.ts";

const code = (e: unknown) => { const r = explain(e); return r instanceof ProgramError ? r.code : r.message.slice(0, 32); };
test("errors a player can act on are recognised in both shapes", () => {
  assert.equal(code({ context: { __code: 7050003 } }), "NoFunds");                       // an empty wallet, as the library reports it
  assert.equal(code({ context: { __code: 4615026, code: 1, index: 0 } }), "NoFunds");
  assert.equal(code({ InstructionError: [0, { Custom: 1 }] }), "NoFunds");               // and as the network does
  assert.equal(code("InsufficientFundsForFee"), "NoFunds");
  assert.equal(code({ InstructionError: [0, { Custom: 0 }] }), "AlreadyExists");
  assert.equal(code({ context: { __code: 4615026, code: 6000, index: 1 } }), "NotAuthority");
  assert.equal(code({ InstructionError: [1, { Custom: 6001 }] }), "TypeNotOpen");
  assert.equal(code({ context: { __code: 7050004 } }), "Solana refused the transaction: ");
});
