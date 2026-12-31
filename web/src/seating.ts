// Match seats across proposals, ballots and the final reveal.
export function position(n: number, count: number) {
  const angle = ((n - 1) * Math.PI * 2) / count;
  return {
    left: 50 + Math.sin(angle) * 41 + "%",
    top: 50 - Math.cos(angle) * 40 + "%",
    "--n": n,
  };
}
