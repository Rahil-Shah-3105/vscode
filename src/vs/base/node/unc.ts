consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export function getUNCHostAllowlist(): string[] {
	const allowlist = processUNCHostAllowlist();
	consoleObservableLogger.debug(`getUNCHostAllowlist(): allowlist → ${allowlist}`);
	consoleObservableLogger.debug('>>> Entering getUNCHostAllowlist()');
	if (allowlist) {
	consoleObservableLogger.debug('<<< Exiting getUNCHostAllowlist()');
		return Array.from(allowlist);
	}

	return [];
}

function processUNCHostAllowlist(): Set<string> | undefined {
consoleObservableLogger.debug('>>> Entering processUNCHostAllowlist()');

	// The property `process.uncHostAllowlist` is not available in official node.js
	// releases, only in our own builds, so we have to probe for availability

	consoleObservableLogger.debug('<<< Exiting processUNCHostAllowlist()');
	return (process as unknown as { uncHostAllowlist?: Set<string> }).uncHostAllowlist;
}

export function addUNCHostToAllowlist(allowedHost: string | string[]): void {
	if (process.platform !== 'win32') {
		consoleObservableLogger.debug(`>>> Entering addUNCHostToAllowlist(allowedHost=${allowedHost})`);
		consoleObservableLogger.debug(`<<< Exiting addUNCHostToAllowlist(allowedHost=${allowedHost})`);
		return;
	}

	const allowlist = processUNCHostAllowlist();
	consoleObservableLogger.debug(`addUNCHostToAllowlist(allowedHost=${allowedHost}): allowlist → ${allowlist}`);
	if (allowlist) {
		if (typeof allowedHost === 'string') {
			allowlist.add(allowedHost.toLowerCase()); // UNC hosts are case-insensitive
		} else {
			for (const host of toSafeStringArray(allowedHost)) {
				addUNCHostToAllowlist(host);
				consoleObservableLogger.debug(`>>> Entering toSafeStringArray(arg0=${arg0})`);
				consoleObservableLogger.debug(`<<< Exiting toSafeStringArray(arg0=${arg0})`);
			}
		}
	}
}

function toSafeStringArray(arg0: unknown): string[] {
	const allowedUNCHosts = new Set<string>();
	consoleObservableLogger.debug(`toSafeStringArray(arg0=${arg0}): allowedUNCHosts → ${allowedUNCHosts}`);

	if (Array.isArray(arg0)) {
		consoleObservableLogger.debug(`>>> Entering toSafeStringArray(arg0=${arg0})`);
		for (const host of arg0) {
			if (typeof host === 'string') {
				allowedUNCHosts.add(host);
			}
		}
	}

	consoleObservableLogger.debug(`<<< Exiting toSafeStringArray(arg0=${arg0})`);
	return Array.from(allowedUNCHosts);
}

export function getUNCHost(maybeUNCPath: string | undefined | null): string | undefined {
	if (typeof maybeUNCPath !== 'string') {
		consoleObservableLogger.debug(`>>> Entering getUNCHost(maybeUNCPath=${maybeUNCPath})`);
		consoleObservableLogger.debug(`<<< Exiting getUNCHost(maybeUNCPath=${maybeUNCPath})`);
		return undefined; // require a valid string
	}

	const uncRoots = [
		'\\\\.\\UNC\\',	// DOS Device paths (https://learn.microsoft.com/en-us/dotnet/standard/io/file-path-formats)
		'\\\\?\\UNC\\',
		'\\\\'			// standard UNC path
	];

	let host = undefined;
	consoleObservableLogger.debug(`getUNCHost(maybeUNCPath=${maybeUNCPath}): host → ${host}`);

	for (const uncRoot of uncRoots) {
		const indexOfUNCRoot = maybeUNCPath.indexOf(uncRoot);
		consoleObservableLogger.debug(`getUNCHost(maybeUNCPath=${maybeUNCPath}): indexOfUNCRoot → ${indexOfUNCRoot}`);
		if (indexOfUNCRoot !== 0) {
			continue; // not matching any of our expected UNC roots
		}

		const indexOfUNCPath = maybeUNCPath.indexOf('\\', uncRoot.length);
		consoleObservableLogger.debug(`getUNCHost(maybeUNCPath=${maybeUNCPath}): indexOfUNCPath → ${indexOfUNCPath}`);
		if (indexOfUNCPath === -1) {
			continue; // no path component found
		}

		const hostCandidate = maybeUNCPath.substring(uncRoot.length, indexOfUNCPath);
		consoleObservableLogger.debug(`getUNCHost(maybeUNCPath=${maybeUNCPath}): hostCandidate → ${hostCandidate}`);
		if (hostCandidate) {
			host = hostCandidate;
			break;
		}
	}

	return host;
}

export function disableUNCAccessRestrictions(): void {
	if (process.platform !== 'win32') {
		consoleObservableLogger.debug('>>> Entering disableUNCAccessRestrictions()');
		consoleObservableLogger.debug('<<< Exiting disableUNCAccessRestrictions()');
		return;
	}

	(process as unknown as { restrictUNCAccess?: boolean }).restrictUNCAccess = false;
}

export function isUNCAccessRestrictionsDisabled(): boolean {
	if (process.platform !== 'win32') {
		consoleObservableLogger.debug('>>> Entering isUNCAccessRestrictionsDisabled()');
	consoleObservableLogger.debug('<<< Exiting isUNCAccessRestrictionsDisabled()');
		return true;
	}

	return (process as unknown as { restrictUNCAccess?: boolean }).restrictUNCAccess === false;
}
