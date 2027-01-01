// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.20;
/// Prototype port of reference/bridge_check.py. Not audited. Must match vectors/bridge.json.
contract BridgeCheck {
    enum Code { OK, SIZE, RANGE, NOT_CANONICAL, MISSING_POINT, MISSING_LINK, FORCES, STRENGTH, BUCKLING, BALANCE, RIGIDITY }
    struct Challenge { int256[2][] anchors; int256[4][] loads; int256[4][] required; }
    struct M { uint32[] adj; int256[2][] r; uint256 fixedMask; uint256 total; uint256 score; uint256 seen; }
    int256 constant S = 1e6; uint256 constant T = 100000; uint256 constant K = 40000000;
    function abs(int256 v) internal pure returns (uint256) { return v < 0 ? uint256(-v) : uint256(v); }
    function isqrt(uint256 n) internal pure returns (uint256) { if (n < 2) return n; uint256 x = n; uint256 y = (x + 1) / 2; while (y < x) { x = y; y = (x + n / x) / 2; } return x; }
    function find(int256[2][] calldata p, int256 x, int256 y) internal pure returns (uint256) { for (uint256 i; i < p.length; i++) if (p[i][0] == x && p[i][1] == y) return i; return 255; }
    function check(Challenge calldata ch, int256[2][] calldata p, uint256[2][] calldata l, int256[] calldata q, uint256[2] calldata start, uint256[3][] calldata steps) external pure returns (Code, uint256, bytes32) {
        M memory m; Code c = shape(ch, p, l, q, m);
        if (c == Code.OK) c = forces(ch, p, l, q, m);
        if (c == Code.OK) c = rigid(p, start, steps, m);
        return c == Code.OK ? (c, m.score, designId(p, l)) : (c, uint256(0), bytes32(0));
    }
    function shape(Challenge calldata ch, int256[2][] calldata p, uint256[2][] calldata l, int256[] calldata q, M memory m) internal pure returns (Code) {
        if (p.length < 2 || p.length > 32 || l.length < 1 || l.length > 60) return Code.SIZE;
        for (uint256 i; i < p.length; i++) if (p[i][0] > 1000 || p[i][0] < -1000 || p[i][1] > 1000 || p[i][1] < -1000) return Code.RANGE;
        for (uint256 i = 1; i < p.length; i++) if (!(p[i-1][0] < p[i][0] || (p[i-1][0] == p[i][0] && p[i-1][1] < p[i][1]))) return Code.NOT_CANONICAL;
        m.adj = new uint32[](p.length);
        for (uint256 i; i < l.length; i++) {
            (uint256 a, uint256 b) = (l[i][0], l[i][1]);
            if (a >= b || b >= p.length) return Code.NOT_CANONICAL;
            if (i > 0 && !(l[i-1][0] < a || (l[i-1][0] == a && l[i-1][1] < b))) return Code.NOT_CANONICAL;
            m.adj[a] |= uint32(1 << b); m.adj[b] |= uint32(1 << a);
        }
        for (uint256 i; i < ch.anchors.length; i++) { uint256 a = find(p, ch.anchors[i][0], ch.anchors[i][1]); if (a == 255) return Code.MISSING_POINT; m.fixedMask |= 1 << a; }
        for (uint256 i; i < ch.loads.length; i++) if (find(p, ch.loads[i][0], ch.loads[i][1]) == 255) return Code.MISSING_POINT;
        for (uint256 i; i < ch.required.length; i++) { uint256 a = find(p, ch.required[i][0], ch.required[i][1]); uint256 b = find(p, ch.required[i][2], ch.required[i][3]); if (a == 255 || b == 255 || m.adj[a] & (1 << b) == 0) return Code.MISSING_LINK; }
        if (q.length != l.length) return Code.FORCES;
        for (uint256 i; i < q.length; i++) if (q[i] > 1e11 || q[i] < -1e11) return Code.FORCES;
        return Code.OK;
    }
    function forces(Challenge calldata ch, int256[2][] calldata p, uint256[2][] calldata l, int256[] calldata q, M memory m) internal pure returns (Code) {
        m.r = new int256[2][](p.length);
        for (uint256 i; i < ch.loads.length; i++) { int256[4] calldata f = ch.loads[i]; uint256 a = find(p, f[0], f[1]); m.r[a][0] += f[2] * S; m.r[a][1] += f[3] * S; m.total += abs(f[2]) + abs(f[3]); }
        for (uint256 k; k < l.length; k++) {
            (uint256 a, uint256 b) = (l[k][0], l[k][1]); int256 dx = p[b][0] - p[a][0]; int256 dy = p[b][1] - p[a][1]; uint256 L2 = uint256(dx * dx + dy * dy);
            m.r[a][0] += q[k] * dx; m.r[a][1] += q[k] * dy; m.r[b][0] -= q[k] * dx; m.r[b][1] -= q[k] * dy;
            uint256 n2 = uint256(q[k] * q[k]) * L2;
            if (n2 > (T * 1e6) ** 2) return Code.STRENGTH;
            if (q[k] < 0 && n2 * L2 * L2 > (K * 1e6) ** 2) return Code.BUCKLING;
            m.score += isqrt(L2 * 10000);
        }
        for (uint256 i; i < p.length; i++) if (m.fixedMask & (1 << i) == 0) { uint256 a = abs(m.r[i][0]); uint256 b = abs(m.r[i][1]); if ((a > b ? a : b) * 1e6 > 100 * m.total * 1e6) return Code.BALANCE; }
        return Code.OK;
    }
    function rigid(int256[2][] calldata p, uint256[2] calldata start, uint256[3][] calldata steps, M memory m) internal pure returns (Code) {
        if (steps.length == 0 && p.length > 2) return Code.RIGIDITY;
        if (start[0] >= start[1] || start[1] >= p.length || m.adj[start[0]] & (1 << start[1]) == 0) return Code.RIGIDITY;
        m.seen = (1 << start[0]) | (1 << start[1]);
        for (uint256 i; i < steps.length; i++) {
            (uint256 n, uint256 a, uint256 b) = (steps[i][0], steps[i][1], steps[i][2]);
            if (n >= p.length || a >= p.length || b >= p.length) return Code.RIGIDITY;
            if (m.seen & (1 << n) != 0 || m.seen & (1 << a) == 0 || m.seen & (1 << b) == 0 || m.adj[n] & (1 << a) == 0 || m.adj[n] & (1 << b) == 0) return Code.RIGIDITY;
            if ((p[a][0] - p[n][0]) * (p[b][1] - p[n][1]) == (p[a][1] - p[n][1]) * (p[b][0] - p[n][0])) return Code.RIGIDITY;
            m.seen |= 1 << n;
        }
        return m.seen == (1 << p.length) - 1 ? Code.OK : Code.RIGIDITY;
    }
    function designId(int256[2][] calldata p, uint256[2][] calldata l) public pure returns (bytes32) {
        bytes memory b = new bytes(20 + p.length * 4 + l.length * 2); bytes memory h = "strussa:design:v1"; uint256 o;
        for (; o < 17; o++) b[o] = h[o];
        b[o++] = bytes1(uint8(1)); b[o++] = bytes1(uint8(p.length)); b[o++] = bytes1(uint8(l.length));
        for (uint256 i; i < p.length; i++) for (uint256 d; d < 2; d++) { uint16 v = uint16(int16(p[i][d])); b[o++] = bytes1(uint8(v)); b[o++] = bytes1(uint8(v >> 8)); }
        for (uint256 i; i < l.length; i++) { b[o++] = bytes1(uint8(l[i][0])); b[o++] = bytes1(uint8(l[i][1])); }
        return sha256(b);
    }
}
