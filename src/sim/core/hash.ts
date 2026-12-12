// A state hash: the exact bits of every number that matters, folded into 64 bits. Two runs that agree on every hash
// are the same run; the first tick where they differ is where to look.

const view = new DataView(new ArrayBuffer(8));

export class Hasher {
  private h1 = 0x811c9dc5;
  private h2 = 0x5bd1e995;

  private byte(b: number): void {
    this.h1 = Math.imul(this.h1 ^ b, 0x01000193) >>> 0;
    this.h2 = Math.imul(this.h2 ^ b, 0x01000193 + 0x9e3779b0) >>> 0;
  }

  /** The number's own bits, so -0, tiny differences and NaN all count. */
  num(x: number): this {
    view.setFloat64(0, x);
    for (let i = 0; i < 8; i++) this.byte(view.getUint8(i));
    return this;
  }

  nums(xs: ArrayLike<number>): this {
    for (let i = 0; i < xs.length; i++) this.num(xs[i]);
    return this;
  }

  str(s: string): this {
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      this.byte(c & 0xff);
      this.byte(c >>> 8);
    }
    return this;
  }

  digest(): string {
    return this.h1.toString(16).padStart(8, '0') + this.h2.toString(16).padStart(8, '0');
  }
}
