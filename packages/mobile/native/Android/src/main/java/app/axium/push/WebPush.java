package app.axium.push;

import android.util.Base64;

import java.math.BigInteger;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.PrivateKey;
import java.security.SecureRandom;
import java.security.interfaces.ECPrivateKey;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECGenParameterSpec;
import java.security.spec.ECParameterSpec;
import java.security.spec.ECPoint;
import java.security.spec.ECPublicKeySpec;
import java.security.spec.PKCS8EncodedKeySpec;
import java.util.Arrays;

import javax.crypto.Cipher;
import javax.crypto.KeyAgreement;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/** A Web Push subscription's keys, which decrypt its messages (RFC 8291). */
public final class WebPush {
	private static final int base64Flags = Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP;

	private final ECPrivateKey privateKey;
	private final byte[] publicKey;
	private final byte[] auth;

	private WebPush(ECPrivateKey privateKey, byte[] publicKey, byte[] auth) {
		this.privateKey = privateKey;
		this.publicKey = publicKey;
		this.auth = auth;
	}

	public static WebPush generate() throws GeneralSecurityException {
		KeyPairGenerator generator = KeyPairGenerator.getInstance("EC");
		generator.initialize(new ECGenParameterSpec("secp256r1"));
		KeyPair pair = generator.generateKeyPair();

		byte[] auth = new byte[16];
		new SecureRandom().nextBytes(auth);

		return new WebPush((ECPrivateKey) pair.getPrivate(), encodePoint(((ECPublicKey) pair.getPublic()).getW()), auth);
	}

	/** Restores keys saved with {@link #privateKey()}, {@link #publicKey()} and {@link #auth()}. */
	public static WebPush restore(String privateKey, String publicKey, String auth) throws GeneralSecurityException {
		PrivateKey key = KeyFactory.getInstance("EC").generatePrivate(new PKCS8EncodedKeySpec(decode(privateKey)));
		return new WebPush((ECPrivateKey) key, decode(publicKey), decode(auth));
	}

	/** The PKCS #8 private key, base64url encoded */
	public String privateKey() {
		return encode(privateKey.getEncoded());
	}

	/** The uncompressed P-256 public key, base64url encoded, as browsers give it in `p256dh` */
	public String publicKey() {
		return encode(publicKey);
	}

	public String auth() {
		return encode(auth);
	}

	/** Decrypts a base64url encoded `aes128gcm` message into text. */
	public String decrypt(String message) throws GeneralSecurityException {
		return new String(decrypt(decode(message)), StandardCharsets.UTF_8);
	}

	public byte[] decrypt(byte[] message) throws GeneralSecurityException {
		ByteBuffer buffer = ByteBuffer.wrap(message);
		if (buffer.remaining() < 21) throw new GeneralSecurityException("Message is too short");

		byte[] salt = new byte[16];
		buffer.get(salt);
		buffer.getInt();
		byte[] senderKey = new byte[buffer.get() & 0xff];
		if (senderKey.length != 65 || buffer.remaining() < senderKey.length + 17) throw new GeneralSecurityException("Malformed message");
		buffer.get(senderKey);
		byte[] ciphertext = new byte[buffer.remaining()];
		buffer.get(ciphertext);

		KeyAgreement agreement = KeyAgreement.getInstance("ECDH");
		agreement.init(privateKey);
		agreement.doPhase(decodePoint(senderKey, privateKey.getParams()), true);
		byte[] secret = agreement.generateSecret();

		byte[] keyInfo = concat("WebPush: info\0".getBytes(StandardCharsets.US_ASCII), publicKey, senderKey);
		byte[] inputKey = hkdf(auth, secret, keyInfo, 32);
		byte[] contentKey = hkdf(salt, inputKey, "Content-Encoding: aes128gcm\0".getBytes(StandardCharsets.US_ASCII), 16);
		byte[] nonce = hkdf(salt, inputKey, "Content-Encoding: nonce\0".getBytes(StandardCharsets.US_ASCII), 12);

		Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
		cipher.init(Cipher.DECRYPT_MODE, new SecretKeySpec(contentKey, "AES"), new GCMParameterSpec(128, nonce));
		byte[] padded = cipher.doFinal(ciphertext);

		int end = padded.length - 1;
		while (end >= 0 && padded[end] == 0) end--;
		if (end < 0 || padded[end] != 2) throw new GeneralSecurityException("Invalid padding");
		return Arrays.copyOf(padded, end);
	}

	public static byte[] decode(String value) {
		return Base64.decode(value, base64Flags);
	}

	public static String encode(byte[] value) {
		return Base64.encodeToString(value, base64Flags);
	}

	private static byte[] hkdf(byte[] salt, byte[] key, byte[] info, int length) throws GeneralSecurityException {
		Mac mac = Mac.getInstance("HmacSHA256");
		mac.init(new SecretKeySpec(salt, "HmacSHA256"));
		byte[] pseudorandomKey = mac.doFinal(key);

		mac.init(new SecretKeySpec(pseudorandomKey, "HmacSHA256"));
		mac.update(info);
		mac.update((byte) 1);
		return Arrays.copyOf(mac.doFinal(), length);
	}

	private static byte[] encodePoint(ECPoint point) {
		byte[] result = new byte[65];
		result[0] = 4;
		copyCoordinate(point.getAffineX(), result, 1);
		copyCoordinate(point.getAffineY(), result, 33);
		return result;
	}

	private static void copyCoordinate(BigInteger coordinate, byte[] target, int offset) {
		byte[] bytes = coordinate.toByteArray();
		int length = Math.min(bytes.length, 32);
		System.arraycopy(bytes, bytes.length - length, target, offset + 32 - length, length);
	}

	private static ECPublicKey decodePoint(byte[] point, ECParameterSpec params) throws GeneralSecurityException {
		if (point[0] != 4) throw new GeneralSecurityException("Public key is not uncompressed");
		BigInteger x = new BigInteger(1, Arrays.copyOfRange(point, 1, 33));
		BigInteger y = new BigInteger(1, Arrays.copyOfRange(point, 33, 65));
		return (ECPublicKey) KeyFactory.getInstance("EC").generatePublic(new ECPublicKeySpec(new ECPoint(x, y), params));
	}

	private static byte[] concat(byte[]... arrays) {
		int length = 0;
		for (byte[] array : arrays) length += array.length;
		ByteBuffer result = ByteBuffer.allocate(length);
		for (byte[] array : arrays) result.put(array);
		return result.array();
	}
}
