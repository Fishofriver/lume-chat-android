package com.lume.chat;

import java.math.BigInteger;
import java.security.MessageDigest;
import java.util.Arrays;

/**
 * Minimal RFC 8032 Ed25519 signature verifier.
 *
 * Android only exposes Ed25519 through the platform security provider from
 * API 33, so verifying extension manifests on older supported devices needs a
 * self-contained implementation. Only verification is implemented; signing
 * happens offline in the release tooling.
 */
final class Ed25519 {
    private static final BigInteger P = BigInteger.ONE.shiftLeft(255).subtract(BigInteger.valueOf(19));
    private static final BigInteger L = BigInteger.ONE.shiftLeft(252)
            .add(new BigInteger("27742317777372353535851937790883648493"));
    private static final BigInteger D = BigInteger.valueOf(-121665)
            .multiply(BigInteger.valueOf(121666).modInverse(P)).mod(P);
    private static final BigInteger I = BigInteger.TWO.modPow(P.subtract(BigInteger.ONE).shiftRight(2), P);
    private static final BigInteger BASE_Y = BigInteger.valueOf(4)
            .multiply(BigInteger.valueOf(5).modInverse(P)).mod(P);
    private static final BigInteger BASE_X = new BigInteger(
            "15112221349535400772501151409588531511454012693041857206046113283949847762202");
    private static final Point BASE = new Point(BASE_X, BASE_Y, BigInteger.ONE,
            BASE_X.multiply(BASE_Y).mod(P));

    private Ed25519() {}

    static boolean verify(byte[] message, byte[] signature, byte[] publicKey) {
        if (signature == null || publicKey == null || signature.length != 64 || publicKey.length != 32) {
            return false;
        }
        try {
            Point a = decode(publicKey);
            if (a == null) return false;
            Point r = decode(Arrays.copyOfRange(signature, 0, 32));
            if (r == null) return false;
            byte[] sBytes = Arrays.copyOfRange(signature, 32, 64);
            BigInteger s = new BigInteger(1, reverse(sBytes));
            if (s.compareTo(L) >= 0) return false;

            MessageDigest sha512 = MessageDigest.getInstance("SHA-512");
            sha512.update(signature, 0, 32);
            sha512.update(publicKey);
            sha512.update(message);
            BigInteger h = new BigInteger(1, reverse(sha512.digest())).mod(L);

            Point lhs = scalarMult(s, BASE);
            Point rhs = add(r, scalarMult(h, a));
            return equal(lhs, rhs);
        } catch (Exception error) {
            return false;
        }
    }

    private static final class Point {
        final BigInteger x;
        final BigInteger y;
        final BigInteger z;
        final BigInteger t;

        Point(BigInteger x, BigInteger y, BigInteger z, BigInteger t) {
            this.x = x;
            this.y = y;
            this.z = z;
            this.t = t;
        }
    }

    private static Point decode(byte[] encoded) {
        byte[] copy = Arrays.copyOf(encoded, 32);
        boolean sign = (copy[31] & 0x80) != 0;
        copy[31] &= 0x7f;
        BigInteger y = new BigInteger(1, reverse(copy));
        if (y.compareTo(P) >= 0) return null;
        BigInteger y2 = y.multiply(y).mod(P);
        BigInteger u = y2.subtract(BigInteger.ONE).mod(P);
        BigInteger v = D.multiply(y2).add(BigInteger.ONE).mod(P);
        BigInteger x2 = u.multiply(v.modInverse(P)).mod(P);
        BigInteger x = x2.modPow(P.add(BigInteger.valueOf(3)).shiftRight(3), P);
        if (!x.multiply(x).mod(P).equals(x2)) {
            x = x.multiply(I).mod(P);
            if (!x.multiply(x).mod(P).equals(x2)) return null;
        }
        if (x.testBit(0) != sign) x = P.subtract(x).mod(P);
        if (x.signum() == 0 && sign) return null;
        return new Point(x, y, BigInteger.ONE, x.multiply(y).mod(P));
    }

    private static Point add(Point p, Point q) {
        BigInteger a = p.y.subtract(p.x).multiply(q.y.subtract(q.x)).mod(P);
        BigInteger b = p.y.add(p.x).multiply(q.y.add(q.x)).mod(P);
        BigInteger c = BigInteger.TWO.multiply(D).multiply(p.t).multiply(q.t).mod(P);
        BigInteger d = BigInteger.TWO.multiply(p.z).multiply(q.z).mod(P);
        BigInteger e = b.subtract(a).mod(P);
        BigInteger f = d.subtract(c).mod(P);
        BigInteger g = d.add(c).mod(P);
        BigInteger h = b.add(a).mod(P);
        return new Point(e.multiply(f).mod(P), g.multiply(h).mod(P),
                f.multiply(g).mod(P), e.multiply(h).mod(P));
    }

    private static Point doublePoint(Point p) {
        BigInteger a = p.x.multiply(p.x).mod(P);
        BigInteger b = p.y.multiply(p.y).mod(P);
        BigInteger c = BigInteger.TWO.multiply(p.z).multiply(p.z).mod(P);
        BigInteger d = P.subtract(a).mod(P); // a = -1
        BigInteger e = p.x.add(p.y).multiply(p.x.add(p.y)).subtract(a).subtract(b).mod(P);
        BigInteger g = d.add(b).mod(P);
        BigInteger f = g.subtract(c).mod(P);
        BigInteger h = d.subtract(b).mod(P);
        return new Point(e.multiply(f).mod(P), g.multiply(h).mod(P),
                f.multiply(g).mod(P), e.multiply(h).mod(P));
    }

    private static Point scalarMult(BigInteger scalar, Point point) {
        Point result = new Point(BigInteger.ZERO, BigInteger.ONE, BigInteger.ONE, BigInteger.ZERO);
        Point addend = point;
        for (int i = 0; i < scalar.bitLength(); i++) {
            if (scalar.testBit(i)) result = add(result, addend);
            addend = doublePoint(addend);
        }
        return result;
    }

    private static boolean equal(Point p, Point q) {
        return p.x.multiply(q.z).mod(P).equals(q.x.multiply(p.z).mod(P))
                && p.y.multiply(q.z).mod(P).equals(q.y.multiply(p.z).mod(P));
    }

    private static byte[] reverse(byte[] input) {
        byte[] out = new byte[input.length];
        for (int i = 0; i < input.length; i++) out[i] = input[input.length - 1 - i];
        return out;
    }
}
