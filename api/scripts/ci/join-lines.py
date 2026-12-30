"""No line of either side is lost at a join. Usage: join-lines.py [merge]. Exit 1 when a line is lost or a removed one is back."""
import collections, subprocess, sys
def git(*a):
    r = subprocess.run(["git", *a], capture_output=True)
    if r.returncode: sys.exit("git " + " ".join(a) + ": " + r.stderr.decode())
    return r.stdout.decode("utf-8", "replace")
merge = sys.argv[1] if len(sys.argv) > 1 else "HEAD"
kids = git("rev-list", "--parents", "-n1", merge).split()
if len(kids) != 3: sys.exit("not a join of two sides: " + " ".join(kids))
me, one, two = kids
base = git("merge-base", one, two).strip()
def names(a, b): return set(git("diff", "--no-renames", "--name-only", a, b).split("\n")) - {""}
def lines(c, f):
    r = subprocess.run(["git", "show", f"{c}:{f}"], capture_output=True)
    return collections.Counter(r.stdout.decode("utf-8", "replace").split("\n")) if r.returncode == 0 else collections.Counter()
n1, n2, bad, both = names(base, one), names(base, two), 0, 0
for f in sorted(n1 | n2):
    b, x, y, m = lines(base, f), lines(one, f), lines(two, f), lines(me, f)
    both += f in n1 and f in n2
    for l in set(b) | set(x) | set(y) | set(m):
        if not l.strip(): continue
        want = b[l] + (x[l] - b[l]) + (y[l] - b[l])
        same = x[l] == y[l] != b[l]          # both sides made the same change: once or twice is right
        if m[l] == want or (same and m[l] == x[l]): continue
        bad += 1
        print("LOST" if m[l] < want else "BACK OR TWICE", f, f"want {want} has {m[l]}", l.strip()[:140])
print(f"LINES base {base[:9]} sides {one[:9]} {two[:9]} files {len(n1 | n2)} both {both} wrong {bad}")
sys.exit(1 if bad else 0)
