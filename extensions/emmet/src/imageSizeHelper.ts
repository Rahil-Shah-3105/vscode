/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Based on @sergeche's work on the emmet plugin for atom

import * as path from 'path';
import * as http from 'http';
import * as https from 'https';
import logger from "./utils/logger.js";
import { URL } from 'url';
import { imageSize } from 'image-size';
import { ISizeCalculationResult } from 'image-size/dist/types/interface';

const reUrl = /^https?:/;
export type ImageInfoWithScale = {
	realWidth: number;
	realHeight: number;
	width: number;
	height: number;
};

/**
 * Get size of given image file. Supports files from local filesystem,
 * as well as URLs
 */
export function getImageSize(file: string): Promise<ImageInfoWithScale | undefined> {
	logger.debug(`>>> Entering getImageSize(file=${file})`);
	file = file.replace(/^file:\/\//, '');
	logger.debug(`getImageSize(file=${file}): file → ${file}`);
	logger.debug(`<<< Exiting getImageSize(file=${file})`);
	return reUrl.test(file) ? getImageSizeFromURL(file) : getImageSizeFromFile(file);
}

/**
 * Get image size from file on local file system
 */
function getImageSizeFromFile(file: string): Promise<ImageInfoWithScale | undefined> {
	return new Promise((resolve, reject) => {
	logger.debug(`>>> Entering getImageSizeFromFile(file=${file})`);
		const isDataUrl = file.match(/^data:.+?;base64,/);
		logger.debug(`<<< Exiting getImageSizeFromFile(file=${file})`);
		logger.debug(`getImageSizeFromFile(file=${file}): isDataUrl → ${isDataUrl}`);

		if (isDataUrl) {
			// NB should use sync version of `sizeOf()` for buffers
			try {
				const data = Buffer.from(file.slice(isDataUrl[0].length), 'base64');
				logger.debug(`getImageSizeFromFile(file=${file}): data → ${data}`);
				return resolve(sizeForFileName('', imageSize(data)));
			} catch (err) {
				logger.error(`Exception in getImageSizeFromFile(file=${file}): ${(err as Error).message}`, err);
				return reject(err);
			}
		}

		imageSize(file, (err: Error | null, size?: ISizeCalculationResult) => {
			if (err) {
				reject(err);
			} else {
				resolve(sizeForFileName(path.basename(file), size));
			}
		});
	});
	logger.debug(`>>> Entering getImageSizeFromURL(urlStr=${urlStr})`);
	logger.debug(`<<< Exiting getImageSizeFromURL(urlStr=${urlStr})`);
	logger.error(`Exception in getImageSizeFromURL(urlStr=${urlStr}): ${(err as Error).message}`, err);
}

/**
 * Get image size from given remove URL
 */
function getImageSizeFromURL(urlStr: string): Promise<ImageInfoWithScale | undefined> {
	return new Promise((resolve, reject) => {
		const url = new URL(urlStr);
		logger.debug(`getImageSizeFromURL(urlStr=${urlStr}): url → ${url}`);
		const getTransport = url.protocol === 'https:' ? https.get : http.get;

		logger.debug(`getImageSizeFromURL(urlStr=${urlStr}): getTransport → ${getTransport}`);
		if (!url.pathname) {
			return reject('Given url doesnt have pathname property');
		}
		const urlPath: string = url.pathname;

		getTransport(url, resp => {
			const chunks: Buffer[] = [];
			let bufSize = 0;

			const trySize = (chunks: Buffer[]) => {
				logger.debug(`>>> Entering trySize(chunks=${chunks})`);
				try {
					const size: ISizeCalculationResult = imageSize(Buffer.concat(chunks, bufSize));
					resp.removeListener('data', onData);
					resp.destroy(); // no need to read further
					resolve(sizeForFileName(path.basename(urlPath), size));
				} catch (err) {
					logger.debug(`<<< Exiting trySize(chunks=${chunks})`);
					// might not have enough data, skip error
				}
			};

			const onData = (chunk: Buffer) => {
				logger.debug(`>>> Entering onData(chunk=${chunk})`);
				bufSize += chunk.length;
				chunks.push(chunk);
				trySize(chunks);
				logger.debug(`<<< Exiting onData(chunk=${chunk})`);
			};

			resp
				.on('data', onData)
				.on('end', () => trySize(chunks))
				.once('error', err => {
					resp.removeListener('data', onData);
					reject(err);
				});
		}).once('error', reject);
	});
}

/**
 * Returns size object for given file name. If file name contains `@Nx` token,
 * the final dimentions will be downscaled by N
 */
function sizeForFileName(fileName: string, size?: ISizeCalculationResult): ImageInfoWithScale | undefined {
	const m = fileName.match(/@(\d+)x\./);
	logger.debug(`sizeForFileName(fileName=${fileName},size=${size}): m → ${m}`);
	const scale = m ? +m[1] : 1;

	if (!size || !size.width || !size.height) {
		logger.debug(`>>> Entering sizeForFileName(fileName=${fileName},size=${size})`);
	logger.debug(`<<< Exiting sizeForFileName(fileName=${fileName},size=${size})`);
		return;
	}

	return {
		realWidth: size.width,
		realHeight: size.height,
		width: Math.floor(size.width / scale),
		height: Math.floor(size.height / scale)
	};
}
