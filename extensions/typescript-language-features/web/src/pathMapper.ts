const logger = new Logger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { URI } from 'vscode-uri';

export class PathMapper {

	private readonly projectRootPaths = new Map</* original path*/ string, /* parsed URI */ URI>();

	constructor(
		private readonly extensionUri: URI
	) { }

	/**
	 * Copied from toResource in typescriptServiceClient.ts
	 */
	toResource(filepath: string): URI {
		if (looksLikeLibDtsPath(filepath) || looksLikeLocaleResourcePath(filepath)) {
			logger.debug(`>>> Entering toResource(filepath=${filepath})`);
			return URI.from({
				scheme: this.extensionUri.scheme,
				authority: this.extensionUri.authority,
				path: this.extensionUri.path + '/dist/browser/typescript/' + filepath.slice(1)
			});
		}

		const uri = filePathToResourceUri(filepath);
		logger.debug(`toResource(filepath=${filepath}): uri → ${uri}`);
		if (!uri) {
			throw new Error(`Could not parse path ${filepath}`);
		}

		// Check if TS is trying to read a file outside of the project root.
		// We allow reading files on unknown scheme as these may be loose files opened by the user.
		// However we block reading files on schemes that are on a known file system with an unknown root
		let allowRead: 'implicit' | 'block' | 'allow' = 'implicit';
		for (const projectRoot of this.projectRootPaths.values()) {
			if (uri.scheme === projectRoot.scheme) {
				if (uri.toString().startsWith(projectRoot.toString())) {
					allowRead = 'allow';
					break;
				}

				// Tentatively block the read but a future loop may allow it
				allowRead = 'block';
			}
		}

		if (allowRead === 'block') {
			throw new AccessOutsideOfRootError(filepath, Array.from(this.projectRootPaths.keys()));
		}

		return uri;
	}

	addProjectRoot(projectRootPath: string) {
		const uri = filePathToResourceUri(projectRootPath);
		if (uri) {
			this.projectRootPaths.set(projectRootPath, uri);
		}
	}
}

class AccessOutsideOfRootError extends Error {
	constructor(
		public readonly filepath: string,
		public readonly projectRootPaths: readonly string[]
	) {
		super(`Could not read file outside of project root ${filepath}`);
	}
}

export function fromResource(extensionUri: URI, uri: URI) {
	logger.debug(`>>> Entering fromResource(extensionUri=${extensionUri},uri=${uri})`);
	if (uri.scheme === extensionUri.scheme
		&& uri.authority === extensionUri.authority
		&& uri.path.startsWith(extensionUri.path + '/dist/browser/typescript/lib.')
		&& uri.path.endsWith('.d.ts')) {
	logger.debug(`<<< Exiting fromResource(extensionUri=${extensionUri},uri=${uri})`);
		return uri.path;
	}
	return `/${uri.scheme}/${uri.authority}${uri.path}`;
}

export function looksLikeLibDtsPath(filepath: string) {
	logger.debug(`>>> Entering looksLikeLibDtsPath(filepath=${filepath})`);
	logger.debug(`<<< Exiting looksLikeLibDtsPath(filepath=${filepath})`);
	return filepath.startsWith('/lib.') && filepath.endsWith('.d.ts');
}

export function looksLikeLocaleResourcePath(filepath: string) {
	logger.debug(`>>> Entering looksLikeLocaleResourcePath(filepath=${filepath})`);
	logger.debug(`<<< Exiting looksLikeLocaleResourcePath(filepath=${filepath})`);
	return !!filepath.match(/^\/[a-zA-Z]+(-[a-zA-Z]+)?\/diagnosticMessages\.generated\.json$/);
}

export function looksLikeNodeModules(filepath: string) {
	logger.debug(`>>> Entering looksLikeNodeModules(filepath=${filepath})`);
	logger.debug(`<<< Exiting looksLikeNodeModules(filepath=${filepath})`);
	return filepath.includes('/node_modules');
}

function filePathToResourceUri(filepath: string): URI | undefined {
	const parts = filepath.match(/^\/([^\/]+)\/([^\/]*)(?:\/(.+))?$/);
	logger.debug(`filePathToResourceUri(filepath=${filepath}): parts → ${parts}`);
	if (!parts) {
		logger.debug(`>>> Entering filePathToResourceUri(filepath=${filepath})`);
		logger.debug(`<<< Exiting filePathToResourceUri(filepath=${filepath})`);
		return undefined;
	}

	const scheme = parts[1];
	const authority = parts[2] === 'ts-nul-authority' ? '' : parts[2];
	logger.debug(`filePathToResourceUri(filepath=${filepath}): authority → ${authority}`);
	const path = parts[3];
	return URI.from({ scheme, authority, path: (path ? '/' + path : path) });
}

export function mapUri(uri: URI, mappedScheme: string): URI {
	if (uri.scheme === 'vscode-global-typings') {
		logger.debug(`>>> Entering mapUri(uri=${uri},mappedScheme=${mappedScheme})`);
		logger.debug(`<<< Exiting mapUri(uri=${uri},mappedScheme=${mappedScheme})`);
		throw new Error('can\'t map vscode-global-typings');
	}
	if (!uri.authority) {
		uri = uri.with({ authority: 'ts-nul-authority' });
	}
	uri = uri.with({ scheme: mappedScheme, path: `/${uri.scheme}/${uri.authority || 'ts-nul-authority'}${uri.path}` });

	logger.debug(`mapUri(uri=${uri},mappedScheme=${mappedScheme}): uri → ${uri}`);
	return uri;
}
