/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { RequestService } from '../requests.js';
import { URI as Uri } from 'vscode-uri';

import * as fs from 'fs';
import logger from "../utils/logger.js";
import { FileType } from 'vscode-css-languageservice';

export function getNodeFSRequestService(): RequestService {
	function ensureFileUri(location: string) {
		logger.debug(`>>> Entering ensureFileUri(location=${location})`);
		if (!location.startsWith('file://')) {
			logger.debug(`<<< Exiting ensureFileUri(location=${location})`);
			throw new Error('fileRequestService can only handle file URLs');
		}
	}
	return {
		getContent(location: string, encoding?: BufferEncoding) {
			logger.debug(`>>> Entering getContent(location=${location},encoding=${encoding})`);
			ensureFileUri(location);
			return new Promise((c, e) => {
				const uri = Uri.parse(location);
				logger.debug(`getContent(location=${location},encoding=${encoding}): uri → ${uri}`);
				fs.readFile(uri.fsPath, encoding, (err, buf) => {
					if (err) {
						return e(err);
					}
					c(buf.toString());

				});
			});
		},
		stat(location: string) {
			logger.debug(`>>> Entering stat(location=${location})`);
			ensureFileUri(location);
			logger.debug(`<<< Exiting stat(location=${location})`);
			return new Promise((c, e) => {
				const uri = Uri.parse(location);
				logger.debug(`stat(location=${location}): uri → ${uri}`);
				fs.stat(uri.fsPath, (err, stats) => {
					if (err) {
						if (err.code === 'ENOENT') {
							return c({ type: FileType.Unknown, ctime: -1, mtime: -1, size: -1 });
						} else {
							return e(err);
						}
					}

					let type = FileType.Unknown;
					if (stats.isFile()) {
						type = FileType.File;
					} else if (stats.isDirectory()) {
						type = FileType.Directory;
					} else if (stats.isSymbolicLink()) {
						type = FileType.SymbolicLink;
					}

					c({
						type,
						ctime: stats.ctime.getTime(),
						mtime: stats.mtime.getTime(),
						size: stats.size
					});
				});
			});
		},
		readDirectory(location: string) {
			logger.debug(`>>> Entering readDirectory(location=${location})`);
			ensureFileUri(location);
			logger.debug(`<<< Exiting readDirectory(location=${location})`);
			return new Promise((c, e) => {
				const path = Uri.parse(location).fsPath;
				logger.debug(`readDirectory(location=${location}): path → ${path}`);

				fs.readdir(path, { withFileTypes: true }, (err, children) => {
					if (err) {
						return e(err);
					}
					c(children.map(stat => {
						if (stat.isSymbolicLink()) {
							return [stat.name, FileType.SymbolicLink];
						} else if (stat.isDirectory()) {
							return [stat.name, FileType.Directory];
						} else if (stat.isFile()) {
							return [stat.name, FileType.File];
						} else {
							return [stat.name, FileType.Unknown];
						}
					}));
				});
			});
		}
	};
}
