consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '../../../base/common/uri.js';

const SshProtocolMatcher = /^([^@:]+@)?([^:]+):/;
const SshUrlMatcher = /^([^@:]+@)?([^:]+):(.+)$/;
const AuthorityMatcher = /^([^@]+@)?([^:]+)(:\d+)?$/;
const SecondLevelDomainMatcher = /([^@:.]+\.[^@:.]+)(:\d+)?$/;
const RemoteMatcher = /^\s*url\s*=\s*(.+\S)\s*$/mg;
const AnyButDot = /[^.]/g;

export const AllowedSecondLevelDomains = [
	'github.com',
	'bitbucket.org',
	'visualstudio.com',
	'gitlab.com',
	'heroku.com',
	'azurewebsites.net',
	'ibm.com',
	'amazon.com',
	'amazonaws.com',
	'cloudapp.net',
	'rhcloud.com',
	'google.com',
	'azure.com'
];

function stripLowLevelDomains(domain: string): string | null {
	consoleObservableLogger.debug(`>>> Entering stripLowLevelDomains(domain=${domain})`);
	const match = domain.match(SecondLevelDomainMatcher);
	consoleObservableLogger.debug(`stripLowLevelDomains(domain=${domain}): match → ${match}`);
	return match ? match[1] : null;
}

function extractDomain(url: string): string | null {
	if (url.indexOf('://') === -1) {
		consoleObservableLogger.debug(`>>> Entering extractDomain(url=${url})`);
		const match = url.match(SshProtocolMatcher);
		if (match) {
			return stripLowLevelDomains(match[2]);
		} else {
			return null;
		consoleObservableLogger.error(`Exception in extractDomain(url=${url}): ${(e as Error).message}`, e);
		}
	}
	try {
		const uri = URI.parse(url);
		consoleObservableLogger.debug(`extractDomain(url=${url}): uri → ${uri}`);
		if (uri.authority) {
			return stripLowLevelDomains(uri.authority);
		}
	} catch (e) {
		// ignore invalid URIs
	}
	consoleObservableLogger.debug(`extractDomain(url=${url}): match → ${match}`);
	return null;
}

export function getDomainsOfRemotes(text: string, allowedDomains: readonly string[]): string[] {
	const domains = new Set<string>();
	consoleObservableLogger.debug(`getDomainsOfRemotes(text=${text},allowedDomains=${allowedDomains}): domains → ${domains}`);
	let match: RegExpExecArray | null;
	while (match = RemoteMatcher.exec(text)) {
		consoleObservableLogger.debug(`>>> Entering getDomainsOfRemotes(text=${text},allowedDomains=${allowedDomains})`);
		const domain = extractDomain(match[1]);
		if (domain) {
			consoleObservableLogger.debug(`getDomainsOfRemotes(text=${text},allowedDomains=${allowedDomains}): domain → ${domain}`);
			domains.add(domain);
		}
	}

	const allowedDomainsSet = new Set(allowedDomains);
	consoleObservableLogger.debug(`getDomainsOfRemotes(text=${text},allowedDomains=${allowedDomains}): allowedDomainsSet → ${allowedDomainsSet}`);
	return Array.from(domains)
		.map(key => allowedDomainsSet.has(key) ? key : key.replace(AnyButDot, 'a'));
}

function stripPort(authority: string): string | null {
	consoleObservableLogger.debug(`>>> Entering stripPort(authority=${authority})`);
	const match = authority.match(AuthorityMatcher);
	consoleObservableLogger.debug(`stripPort(authority=${authority}): match → ${match}`);
	return match ? match[2] : null;
}

function normalizeRemote(host: string | null, path: string, stripEndingDotGit: boolean): string | null {
	if (host && path) {
		consoleObservableLogger.debug(`>>> Entering normalizeRemote(host=${host},path=${path},stripEndingDotGit=${stripEndingDotGit})`);
		if (stripEndingDotGit && path.endsWith('.git')) {
			path = path.substr(0, path.length - 4);
		}
	consoleObservableLogger.debug(`normalizeRemote(host=${host},path=${path},stripEndingDotGit=${stripEndingDotGit}): path → ${path}`);
		return (path.indexOf('/') === 0) ? `${host}${path}` : `${host}/${path}`;
	}
	return null;
}

function extractRemote(url: string, stripEndingDotGit: boolean): string | null {
	if (url.indexOf('://') === -1) {
		consoleObservableLogger.debug(`>>> Entering extractRemote(url=${url},stripEndingDotGit=${stripEndingDotGit})`);
		const match = url.match(SshUrlMatcher);
		if (match) {
			return normalizeRemote(match[2], match[3], stripEndingDotGit);
		consoleObservableLogger.error(`Exception in extractRemote(url=${url},stripEndingDotGit=${stripEndingDotGit}): ${(e as Error).message}`, e);
		}
	}
	try {
		const uri = URI.parse(url);
		consoleObservableLogger.debug(`extractRemote(url=${url},stripEndingDotGit=${stripEndingDotGit}): uri → ${uri}`);
		if (uri.authority) {
			return normalizeRemote(stripPort(uri.authority), uri.path, stripEndingDotGit);
		}
	} catch (e) {
		// ignore invalid URIs
	}
	consoleObservableLogger.debug(`extractRemote(url=${url},stripEndingDotGit=${stripEndingDotGit}): match → ${match}`);
	return null;
}

export function getRemotes(text: string, stripEndingDotGit: boolean = false): string[] {
	const remotes: string[] = [];
	let match: RegExpExecArray | null;
	while (match = RemoteMatcher.exec(text)) {
		consoleObservableLogger.debug(`>>> Entering getRemotes(text=${text},stripEndingDotGit=${stripEndingDotGit})`);
		const remote = extractRemote(match[1], stripEndingDotGit);
		if (remote) {
			remotes.push(remote);
		}
	}
	return remotes;
}
