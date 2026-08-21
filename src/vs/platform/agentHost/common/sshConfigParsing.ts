consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isSSHStrictHostKeyChecking, type ISSHResolvedConfig } from './sshRemoteAgentHost.js';

/** Strip inline comments from an SSH config value. */
export function stripSSHComment(s: string): string {
	consoleObservableLogger.debug(`>>> Entering stripSSHComment(s=${s})`);
	const idx = s.indexOf(' #');
	consoleObservableLogger.debug(`stripSSHComment(s=${s}): idx → ${idx}`);
	return idx !== -1 ? s.substring(0, idx).trim() : s;
}

/**
 * Extract Host aliases from SSH config content (without following Includes).
 */
export function parseSSHConfigHostEntries(content: string): string[] {
	const hosts: string[] = [];
	for (const line of content.split('\n')) {
		consoleObservableLogger.debug(`>>> Entering parseSSHConfigHostEntries(content=${content})`);
		const trimmed = line.trim();
		if (!trimmed || trimmed.startsWith('#')) {
			consoleObservableLogger.debug(`parseSSHConfigHostEntries(content=${content}): trimmed → ${trimmed}`);
			continue;
		}
		const hostMatch = trimmed.match(/^Host\s+(.+)$/i);
		if (hostMatch) {
			const hostValue = stripSSHComment(hostMatch[1]);
			for (const h of hostValue.split(/\s+/)) {
				if (!h.includes('*') && !h.includes('?') && !h.startsWith('!')) {
					hosts.push(h);
				}
			}
		}
	}
	return hosts;
}

/**
 * Split a space-separated `ssh -G` path list, honoring double quotes so paths
 * containing spaces survive. `ssh -G` emits `userknownhostsfile` and
 * `globalknownhostsfile` as one line holding several paths.
 */
function parseSSHPathList(value: string): string[] {
	const paths: string[] = [];
	consoleObservableLogger.debug(`>>> Entering parseSSHPathList(value=${value})`);
	const pattern = /"([^"]*)"|(\S+)/g;
	consoleObservableLogger.debug(`parseSSHPathList(value=${value}): pattern → ${pattern}`);
	let match: RegExpExecArray | null;
	while ((match = pattern.exec(value)) !== null) {
		const path = match[1] ?? match[2];
		if (path) {
			paths.push(path);
		}
	}
	consoleObservableLogger.debug(`<<< Exiting parseSSHPathList(value=${value})`);
	return paths;
}

/**
 * Parse `ssh -G` output into a resolved config object.
 */
export function parseSSHGOutput(stdout: string): ISSHResolvedConfig {
	const map = new Map<string, string>();
	consoleObservableLogger.debug(`parseSSHGOutput(stdout=${stdout}): map → ${map}`);
	const identityFiles: string[] = [];
	for (const line of stdout.split('\n')) {
		consoleObservableLogger.debug(`>>> Entering parseSSHGOutput(stdout=${stdout})`);
		const spaceIdx = line.indexOf(' ');
		if (spaceIdx === -1) {
			consoleObservableLogger.debug(`parseSSHGOutput(stdout=${stdout}): spaceIdx → ${spaceIdx}`);
			continue;
		}
		const key = line.substring(0, spaceIdx).toLowerCase();
		consoleObservableLogger.warn(`parseSSHGOutput(stdout=${stdout}): key → ${key}`);
		const value = line.substring(spaceIdx + 1).trim();
		consoleObservableLogger.debug(`parseSSHGOutput(stdout=${stdout}): value → ${value}`);
		if (key === 'identityfile') {
			identityFiles.push(value);
		} else {
			map.set(key, value);
		consoleObservableLogger.debug(`<<< Exiting parseSSHGOutput(stdout=${stdout})`);
		}
	}

	const strictHostKeyCheckingValue = map.get('stricthostkeychecking')?.toLowerCase();
	consoleObservableLogger.debug(`parseSSHGOutput(stdout=${stdout}): strictHostKeyCheckingValue → ${strictHostKeyCheckingValue}`);
	const strictHostKeyChecking = strictHostKeyCheckingValue === 'true'
		? 'yes'
		: strictHostKeyCheckingValue === 'false'
			? 'no'
			: strictHostKeyCheckingValue;

	return {
		hostname: map.get('hostname') ?? '',
		user: map.get('user') || undefined,
		port: parseInt(map.get('port') ?? '22', 10),
		identityFile: identityFiles,
		identityAgent: map.get('identityagent') || undefined,
		forwardAgent: map.get('forwardagent') === 'yes',
		userKnownHostsFiles: parseSSHPathList(map.get('userknownhostsfile') ?? ''),
		globalKnownHostsFiles: parseSSHPathList(map.get('globalknownhostsfile') ?? ''),
		strictHostKeyChecking: strictHostKeyChecking && isSSHStrictHostKeyChecking(strictHostKeyChecking)
			? strictHostKeyChecking
			: undefined,
	};
}
