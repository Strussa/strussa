// Reads and writes the program's Borsh layouts. Little-endian.
import { getAddressDecoder, getAddressEncoder, type Address } from "@solana/kit";

const toAddress = getAddressDecoder(), fromAddress = getAddressEncoder();

export class Writer {
  private parts: number[] = [];
  raw(b: ArrayLike<number>) { for (let i = 0; i < b.length; i++) this.parts.push(b[i]); return this; }
  /** Two's complement, so it also writes signed numbers. */
  int(v: number | bigint, size: number) { let n = BigInt.asUintN(size * 8, BigInt(v)); for (let i = 0; i < size; i++) { this.parts.push(Number(n & 255n)); n >>= 8n; } return this; }
  address(a: Address) { return this.raw(fromAddress.encode(a)); }
  text(s: string) { const b = new TextEncoder().encode(s); return this.int(b.length, 4).raw(b); }
  list<T>(items: readonly T[], each: (v: T) => void) { this.int(items.length, 4); items.forEach(each); return this; }
  done() { return Uint8Array.from(this.parts); }
}

export class Reader {
  private at = 0;
  private readonly b: Uint8Array;
  constructor(b: Uint8Array) { this.b = b; }
  raw(n: number) { if (this.at + n > this.b.length) throw new Error("account data is too short"); return this.b.slice(this.at, (this.at += n)); }
  big(size: number, signed = false) { const v = this.raw(size).reduceRight((n, x) => (n << 8n) | BigInt(x), 0n); return signed ? BigInt.asIntN(size * 8, v) : v; }
  uint(size: number) { return Number(this.big(size)); }
  sint(size: number) { return Number(this.big(size, true)); }
  address() { return toAddress.decode(this.raw(32)); }
  text() { return new TextDecoder().decode(this.raw(this.uint(4))); }
  list<T>(each: () => T): T[] { return Array.from({ length: this.uint(4) }, each); }
  option<T>(each: () => T): T | null { return this.uint(1) ? each() : null; }
}

export const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
export const unhex = (s: string) => Uint8Array.from(s.match(/../g) ?? [], (x) => parseInt(x, 16));
export const base64 = (b: Uint8Array) => btoa(Array.from(b, (x) => String.fromCharCode(x)).join(""));
export const unbase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
