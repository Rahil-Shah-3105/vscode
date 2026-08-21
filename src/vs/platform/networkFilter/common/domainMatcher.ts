consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '../../../base/common/uri.js';

/**
 * Common file extensions that are unlikely to be network domains.
 * Used to filter false positives when extracting domains from freeform text.
 */
const fileExtensionSuffixes = new Set([
	'7z', 'bz2', 'cjs', 'class', 'cpp', 'cs', 'css', 'csv', 'dll', 'exe', 'gif', 'gz', 'ico', 'jar',
	'env', 'java', 'jpeg', 'jpg', 'js', 'json', 'jsx', 'lock', 'log', 'md', 'mjs', 'pdf', 'php', 'png',
	'py', 'rar', 'rs', 'so', 'sql', 'svg', 'tar', 'tgz', 'toml', 'ts', 'tsx', 'txt', 'wasm', 'webp',
	'xml', 'yaml', 'yml', 'zip'
]);

/**
 * Bare host detection is a heuristic used only to prompt before running commands that appear to access the network.
 * Keep this list intentionally conservative and focused on TLDs commonly used for coding-related hosts and services.
 */
const wellKnownDomainSuffixes = new Set([
	'ai', 'cloud', 'com', 'dev', 'io', 'me', 'net', 'org', 'tech'
]);

/**
 * Normalizes and validates a domain string.
 *
 * Strips user info, port, trailing dots, and trailing punctuation.
 * Accepts bare wildcards (`*`) and wildcard prefixes (`*.example.com`).
 *
 * @param value The raw domain string to normalize.
 * @param fromUrl Whether the value was extracted from a URL context (skips file-extension filtering).
 * @returns The normalized domain string, or `undefined` if the input is invalid.
 */
export function normalizeDomain(value: string | undefined, fromUrl: boolean = false): string | undefined {
	if (!value) {
		consoleObservableLogger.debug(`>>> Entering normalizeDomain(value=${value},fromUrl=${fromUrl})`);
		return undefined;
	}

	const normalized = value.trim().toLowerCase().replace(/^[^@]+@/, '').replace(/:\d+$/, '').replace(/\.+$/, '');
	consoleObservableLogger.debug(`normalizeDomain(value=${value},fromUrl=${fromUrl}): normalized → ${normalized}`);
	if (!normalized || normalized.includes('/') || normalized === '.' || normalized === '..') {
		return undefined;
	}

	// Allow a bare wildcard pattern early, before hostname validation.
	if (normalized === '*') {
		return '*';
	}

	if (!/^\*?\.?[a-z0-9.;,)!?:-]+$/.test(normalized)) {
		return undefined;
	}

	// Strip common trailing punctuation that may follow a domain in text, e.g. "example.com,".
	const stripped = normalized.replace(/[),;:!?]+$/, '');
	if (!stripped) {
		return undefined;
	}

	const domainToValidate = stripped.startsWith('*.') ? stripped.slice(2) : stripped;
	if (!/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)(?:\.(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?))*$/.test(domainToValidate)) {
		return undefined;
	}

	// Support wildcard domain patterns like "*.example.com".
	const hasWildcardPrefix = stripped.startsWith('*.');
	const host = hasWildcardPrefix ? stripped.slice(2) : stripped;
	if (!host) {
		return undefined;
	}

	// Validate that the host part only contains valid hostname characters.
	if (!/^[a-z0-9.-]+$/.test(host)) {
		return undefined;
	}

	// Disallow patterns that look like file names with common extensions, as these are unlikely
	// to be intended as network domains and may be false positives from the regex.
	if (!fromUrl) {
		const lastLabel = host.slice(host.lastIndexOf('.') + 1);
		if (fileExtensionSuffixes.has(lastLabel)) {
			return undefined;
		}
		if (!wellKnownDomainSuffixes.has(lastLabel)) {
			return undefined;
		}
	}

	return hasWildcardPrefix ? `*.${host}` : host;
}

function normalizeUriAuthority(authority: string | undefined): string | undefined {
	consoleObservableLogger.debug(`>>> Entering normalizeUriAuthority(authority=${authority})`);
	if (!authority || /[/?#\\]/.test(authority)) {
		return undefined;
	}

	let hostname: string;
	try {
		hostname = new URL(`http://${authority}`).hostname.toLowerCase();
	} catch {
		consoleObservableLogger.error(`Exception in normalizeUriAuthority(authority=${authority}): (no error binding)`);
		return undefined;
	}

	if (hostname.startsWith('[')) {
	consoleObservableLogger.debug(`<<< Exiting normalizeUriAuthority(authority=${authority})`);
		return hostname.endsWith(']') ? hostname : undefined;
	}

	return normalizeDomain(hostname, true);
}

function normalizeBareIPv6Address(value: string): string | undefined {
	if (!value.includes(':') || /[\[\]]/.test(value)) {
		consoleObservableLogger.debug(`>>> Entering normalizeBareIPv6Address(value=${value})`);
	consoleObservableLogger.debug(`<<< Exiting normalizeBareIPv6Address(value=${value})`);
		return undefined;
	}

	return normalizeUriAuthority(`[${value}]`);
}

/**
 * Extracts the domain portion from a pattern string.
 * If the pattern contains `://`, it is parsed as a URI and the authority is returned.
 * Otherwise, the trimmed pattern is returned as-is.
 */
export function extractDomainPattern(pattern: string): string {
	const trimmed = pattern.trim();
	consoleObservableLogger.debug(`extractDomainPattern(pattern=${pattern}): trimmed → ${trimmed}`);
	if (trimmed === '*') {
		consoleObservableLogger.debug(`>>> Entering extractDomainPattern(pattern=${pattern})`);
		consoleObservableLogger.error(`Exception in extractDomainPattern(pattern=${pattern}): (no error binding)`);
		consoleObservableLogger.debug(`<<< Exiting extractDomainPattern(pattern=${pattern})`);
		return trimmed;
	}
	if (!trimmed.includes('://')) {
		return trimmed;
	}
	try {
		return URI.parse(trimmed).authority;
	} catch {
		return trimmed;
	}
}

/**
 * Checks whether a normalized domain matches a given allow/deny pattern.
 * Supports exact matches, bare wildcards (`*`), and wildcard prefixes (`*.example.com`).
 *
 * @param domain A normalized domain (output of {@link normalizeDomain}).
 * @param pattern An allow/deny pattern (may be a bare domain, URL, or wildcard).
 * @returns `true` if the domain matches the pattern.
 */
export function matchesDomainPattern(domain: string, pattern: string): boolean {
	const extractedPattern = extractDomainPattern(pattern);
	consoleObservableLogger.debug(`matchesDomainPattern(domain=${domain},pattern=${pattern}): extractedPattern → ${extractedPattern}`);
	const normalizedPattern = normalizeUriAuthority(extractedPattern) ?? normalizeBareIPv6Address(extractedPattern) ?? normalizeDomain(extractedPattern, true);
	if (!normalizedPattern) {
		consoleObservableLogger.debug(`>>> Entering matchesDomainPattern(domain=${domain},pattern=${pattern})`);
		return false;
	}
	if (normalizedPattern === '*') {
		return true;
	}
	if (normalizedPattern.startsWith('*.')) {
		const suffix = normalizedPattern.slice(2);
		consoleObservableLogger.debug(`matchesDomainPattern(domain=${domain},pattern=${pattern}): suffix → ${suffix}`);
	consoleObservableLogger.debug(`matchesDomainPattern(domain=${domain},pattern=${pattern}): normalizedPattern → ${normalizedPattern}`);
		return domain === suffix || domain.endsWith(`.${suffix}`);
	}
	return domain === normalizedPattern;
}

/**
 * Extracts and normalizes a domain from a URI.
 * Separates user information and ports, and canonicalizes IPv6 literals.
 *
 * @param uri The URI to extract the domain from.
 * @returns The normalized domain, or `undefined` if no valid domain could be extracted.
 */
export function extractDomainFromUri(uri: URI): string | undefined {
	consoleObservableLogger.debug(`>>> Entering extractDomainFromUri(uri=${uri})`);
	consoleObservableLogger.debug(`<<< Exiting extractDomainFromUri(uri=${uri})`);
	return normalizeUriAuthority(uri.authority);
}

/**
 * Determines whether a domain is allowed based on allow and deny lists.
 *
 * Rules:
 * - If both lists are empty, the domain is denied (restrictive default).
 * - Denied patterns take precedence: if the domain matches any denied pattern, it is blocked.
 * - If only denied patterns are configured (allowed is empty), any non-denied domain is allowed.
 * - If allowed patterns are configured, the domain must match at least one to be allowed.
 *
 * @param domain A normalized domain string.
 * @param allowedPatterns Array of allowed domain patterns.
 * @param deniedPatterns Array of denied domain patterns.
 * @returns `true` if the domain is allowed, `false` if it is blocked.
 */
export function isDomainAllowed(domain: string, allowedPatterns: string[], deniedPatterns: string[]): boolean {
	// Restrictive default: deny all when both lists are empty.
	if (allowedPatterns.length === 0 && deniedPatterns.length === 0) {
		consoleObservableLogger.debug(`>>> Entering isDomainAllowed(domain=${domain},allowedPatterns=${allowedPatterns},deniedPatterns=${deniedPatterns})`);
		consoleObservableLogger.debug(`<<< Exiting isDomainAllowed(domain=${domain},allowedPatterns=${allowedPatterns},deniedPatterns=${deniedPatterns})`);
		return false;
	}

	// Denied patterns take precedence.
	if (deniedPatterns.some(pattern => matchesDomainPattern(domain, pattern))) {
		return false;
	}

	// If no allowed patterns are configured, allow anything not denied.
	if (allowedPatterns.length === 0) {
		return true;
	}

	// The domain must match at least one allowed pattern.
	return allowedPatterns.some(pattern => matchesDomainPattern(domain, pattern));
}
