import Logger from "./utils/logger.js";
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { base64Encode } from './node/buffer';

export function randomUUID() {
	Logger.debug('>>> Entering randomUUID()');
	Logger.debug('<<< Exiting randomUUID()');
	return crypto.randomUUID();
}

function dec2hex(dec: number): string {
	Logger.debug(`>>> Entering dec2hex(dec=${dec})`);
	Logger.debug(`<<< Exiting dec2hex(dec=${dec})`);
	return ('0' + dec.toString(16)).slice(-2);
}

export function generateCodeVerifier(): string {
	Logger.debug('>>> Entering generateCodeVerifier()');
	const array = new Uint32Array(56 / 2);
	Logger.debug(`generateCodeVerifier(): array → ${array}`);
	crypto.getRandomValues(array);
	Logger.debug('<<< Exiting generateCodeVerifier()');
	return Array.from(array, dec2hex).join('');
}

function sha256(plain: string | undefined) {
	Logger.debug(`>>> Entering sha256(plain=${plain})`);
	const encoder = new TextEncoder();
	const data = encoder.encode(plain);
	Logger.debug(`sha256(plain=${plain}): encoder → ${encoder}`);
	Logger.debug(`sha256(plain=${plain}): data → ${data}`);
	return crypto.subtle.digest('SHA-256', data);
}

function base64urlencode(a: ArrayBuffer) {
	Logger.debug(`>>> Entering base64urlencode(a=${a})`);
	let str = '';
	const bytes = new Uint8Array(a);
	Logger.debug(`base64urlencode(a=${a}): str → ${str}`);
	Logger.debug(`base64urlencode(a=${a}): bytes → ${bytes}`);
	const len = bytes.byteLength;
	for (let i = 0; i < len; i++) {
		str += String.fromCharCode(bytes[i]);
	}
	Logger.debug(`<<< Exiting base64urlencode(a=${a})`);
	return base64Encode(str)
		.replace(/\+/g, '-')
		.replace(/\//g, '_')
		.replace(/=+$/, '');
}

export async function generateCodeChallenge(v: string) {
	Logger.debug(`>>> Entering generateCodeChallenge(v=${v})`);
	const hashed = await sha256(v);
	const base64encoded = base64urlencode(hashed);
	Logger.debug(`generateCodeChallenge(v=${v}): base64encoded → ${base64encoded}`);
	return base64encoded;
}
