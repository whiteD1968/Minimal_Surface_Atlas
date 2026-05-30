export function evaluateSurface(key, x, y, z) {
  switch (key) {
    case "gyroid":
      return Math.sin(x) * Math.cos(y) + Math.sin(y) * Math.cos(z) + Math.sin(z) * Math.cos(x);
    case "schwarzG":
      return Math.cos(x) + Math.cos(y) + Math.cos(z) + Math.sin(x) * Math.sin(y) * Math.sin(z);
    case "schwarzP":
      return Math.cos(x) + Math.cos(y) + Math.cos(z);
    case "schwarzD":
      return (
        Math.sin(x) * Math.sin(y) * Math.sin(z) +
        Math.sin(x) * Math.cos(y) * Math.cos(z) +
        Math.cos(x) * Math.sin(y) * Math.cos(z) +
        Math.cos(x) * Math.cos(y) * Math.sin(z)
      );
    case "neovius":
      return 3 * (Math.cos(x) + Math.cos(y) + Math.cos(z)) + 4 * Math.cos(x) * Math.cos(y) * Math.cos(z);
    case "scherk1":
      return Math.sin(z) - Math.sinh(x * 0.5) * Math.sinh(y * 0.5);
    case "scherk2":
      return Math.cos(z) - Math.cosh(x * 0.35) + Math.cosh(y * 0.35);
    case "iwp":
      return (
        2 * (Math.cos(x) * Math.cos(y) + Math.cos(y) * Math.cos(z) + Math.cos(z) * Math.cos(x)) -
        (Math.cos(2 * x) + Math.cos(2 * y) + Math.cos(2 * z))
      );
    case "fischerKochS":
      return (
        Math.cos(2 * x) * Math.sin(y) * Math.cos(z) +
        Math.cos(2 * y) * Math.sin(z) * Math.cos(x) +
        Math.cos(2 * z) * Math.sin(x) * Math.cos(y)
      );
    case "lidinoid":
      return (
        Math.sin(2 * x) * Math.cos(y) * Math.sin(z) +
        Math.sin(2 * y) * Math.cos(z) * Math.sin(x) +
        Math.sin(2 * z) * Math.cos(x) * Math.sin(y) -
        Math.cos(2 * x) * Math.cos(2 * y) -
        Math.cos(2 * y) * Math.cos(2 * z) -
        Math.cos(2 * z) * Math.cos(2 * x)
      );
    case "batwing":
      return Math.sin(x) * Math.cos(y) + Math.sin(y) * Math.cos(z) - 0.5 * Math.cos(x + z);
    default:
      return Math.sin(x) * Math.cos(y) + Math.sin(y) * Math.cos(z) + Math.sin(z) * Math.cos(x);
  }
}
