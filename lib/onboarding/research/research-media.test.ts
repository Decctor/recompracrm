import assert from "node:assert/strict";
import test from "node:test";
import type { FileStorage } from "./research-media";
import { downloadResearchImage, isPrivateAddress, RESEARCH_IMAGE_MAX_BYTES, rehostResearchImage, sniffImageType } from "./research-media";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
const publicDns = async () => ["157.240.1.63"];
const imageFetch =
	(bytes: Uint8Array, headers: Record<string, string> = { "content-type": "image/png" }, seen?: RequestInit[]) =>
	async (_url: string | URL | Request, init?: RequestInit) => {
		seen?.push(init!);
		return new Response(Buffer.from(bytes), { status: 200, headers });
	};

test("private, loopback, link-local and mapped addresses are rejected", () => {
	for (const address of [
		"10.0.0.1",
		"127.0.0.1",
		"169.254.169.254",
		"172.20.1.1",
		"192.168.0.10",
		"100.64.0.1",
		"0.0.0.0",
		"::1",
		"fd00::1",
		"fe80::1",
		"::ffff:10.0.0.1",
	])
		assert.equal(isPrivateAddress(address), true, address);
	for (const address of ["157.240.1.63", "8.8.8.8", "2a03:2880:f12f:83:face:b00c:0:25de"]) assert.equal(isPrivateAddress(address), false, address);
});

test("image type comes from the bytes, not the header", () => {
	assert.equal(sniffImageType(PNG), "image/png");
	assert.equal(sniffImageType(JPEG), "image/jpeg");
	assert.equal(sniffImageType(new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 ")), "image/webp");
	assert.equal(sniffImageType(new TextEncoder().encode("<svg onload=alert(1)>")), null);
	assert.equal(sniffImageType(new TextEncoder().encode("GIF89a")), null);
});

test("downloads only public HTTPS images, without redirects, within the size cap", async () => {
	const seen: RequestInit[] = [];
	const ok = await downloadResearchImage("https://scontent.cdninstagram.com/v/logo.jpg", {
		resolve: publicDns,
		fetch: imageFetch(PNG, undefined, seen),
	});
	assert.equal(ok?.mimeType, "image/png");
	assert.equal(seen[0].redirect, "error");

	assert.equal(await downloadResearchImage("http://scontent.cdninstagram.com/v/logo.jpg", { resolve: publicDns, fetch: imageFetch(PNG) }), null);
	assert.equal(await downloadResearchImage("https://evil.example.com/x.png", { resolve: async () => ["10.0.0.5"], fetch: imageFetch(PNG) }), null);
	// An SVG/HTML served as image/png is refused.
	assert.equal(
		await downloadResearchImage("https://cdn.example.com/x.png", { resolve: publicDns, fetch: imageFetch(new TextEncoder().encode("<svg/>")) }),
		null,
	);
	const huge = new Uint8Array(RESEARCH_IMAGE_MAX_BYTES + 1);
	huge.set(PNG);
	assert.equal(await downloadResearchImage("https://cdn.example.com/big.png", { resolve: publicDns, fetch: imageFetch(huge, {}) }), null);
	assert.equal(
		await downloadResearchImage("https://cdn.example.com/x.png", {
			resolve: publicDns,
			fetch: async () => {
				throw new TypeError("redirect mode is set to error");
			},
		}),
		null,
	);
});

test("re-hosting stores the bytes for the organization and returns an absolute URL", async () => {
	const saved: Array<{ organizacaoId: string; mimeType: string }> = [];
	const storage: FileStorage = {
		save: async (input) => {
			saved.push({ organizacaoId: input.organizacaoId, mimeType: input.mimeType });
			return { storageId: "org-1/abc", url: "/organization-logos/org-1/abc" };
		},
	};
	const url = await rehostResearchImage({
		url: "https://scontent.cdninstagram.com/v/logo.jpg",
		organizacaoId: "org-1",
		storage,
		origin: "https://chats.example.com",
		resolve: publicDns,
		fetch: imageFetch(JPEG),
	});
	assert.equal(url, "https://chats.example.com/organization-logos/org-1/abc");
	assert.deepEqual(saved, [{ organizacaoId: "org-1", mimeType: "image/jpeg" }]);
});
