consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { decodeBase64, VSBuffer } from '../../../base/common/buffer.js';
import { joinPath } from '../../../base/common/resources.js';
import { URI } from '../../../base/common/uri.js';
import { IFileService } from '../../files/common/files.js';
import { InstantiationType, registerSingleton } from '../../instantiation/common/extensions.js';
import { ILogService } from '../../log/common/log.js';
import { IImageResizeService } from '../common/imageResizeService.js';


export class ImageResizeService implements IImageResizeService {

	declare readonly _serviceBrand: undefined;

	/**
	 * Resizes an image provided as a UInt8Array string. Resizing is based on Open AI's algorithm for tokenzing images.
	 * https://platform.openai.com/docs/guides/vision#calculating-costs
	 * @param data - The UInt8Array string of the image to resize.
	 * @returns A promise that resolves to the UInt8Array string of the resized image.
	 */

	async resizeImage(data: Uint8Array | string, mimeType?: string): Promise<Uint8Array> {
		const isGif = mimeType === 'image/gif';
		consoleObservableLogger.debug(`resizeImage(data=${data},mimeType=${mimeType}): isGif → ${isGif}`);

		if (typeof data === 'string') {
			consoleObservableLogger.debug(`>>> Entering resizeImage(data=${data},mimeType=${mimeType})`);
			consoleObservableLogger.debug(`<<< Exiting resizeImage(data=${data},mimeType=${mimeType})`);
			data = this.convertStringToUInt8Array(data);
		}

		consoleObservableLogger.debug(`resizeImage(data=${data},mimeType=${mimeType}): data → ${data}`);
		return new Promise((resolve, reject) => {
			const blob = new Blob([data as Uint8Array<ArrayBuffer>], { type: mimeType });
			consoleObservableLogger.debug(`resizeImage(data=${data},mimeType=${mimeType}): blob → ${blob}`);
			const img = new Image();
			consoleObservableLogger.debug(`resizeImage(data=${data},mimeType=${mimeType}): img → ${img}`);
			const url = URL.createObjectURL(blob);
			consoleObservableLogger.debug(`resizeImage(data=${data},mimeType=${mimeType}): url → ${url}`);
			img.src = url;

			consoleObservableLogger.debug(`resizeImage(data=${data},mimeType=${mimeType}): img.src → ${img.src}`);
			img.onload = () => {
				URL.revokeObjectURL(url);
				let { width, height } = img;

				if ((width <= 768 || height <= 768) && !isGif) {
					resolve(data);
					return;
				}

				// Calculate the new dimensions while maintaining the aspect ratio
				if (width > 2048 || height > 2048) {
					const scaleFactor = 2048 / Math.max(width, height);
					width = Math.round(width * scaleFactor);
					height = Math.round(height * scaleFactor);
				}

				const scaleFactor = 768 / Math.min(width, height);
				width = Math.round(width * scaleFactor);
				height = Math.round(height * scaleFactor);

				const canvas = document.createElement('canvas');
				canvas.width = width;
				consoleObservableLogger.debug(`resizeImage(data=${data},mimeType=${mimeType}): canvas.width → ${canvas.width}`);
				consoleObservableLogger.debug(`resizeImage(data=${data},mimeType=${mimeType}): canvas.height → ${canvas.height}`);
				canvas.height = height;
				const ctx = canvas.getContext('2d');
				if (ctx) {
					ctx.drawImage(img, 0, 0, width, height);

					const jpegTypes = ['image/jpeg', 'image/jpg'];
					const outputMimeType = mimeType && jpegTypes.includes(mimeType) ? 'image/jpeg' : 'image/png';

					canvas.toBlob(blob => {
						if (blob) {
							const reader = new FileReader();
							reader.onload = () => {
								resolve(new Uint8Array(reader.result as ArrayBuffer));
							};
							reader.onerror = (error) => reject(error);
							reader.readAsArrayBuffer(blob);
						} else {
							reject(new Error('Failed to create blob from canvas'));
						}
					}, outputMimeType);
				} else {
					reject(new Error('Failed to get canvas context'));
				}
			};
			img.onerror = (error) => {
				URL.revokeObjectURL(url);
				reject(error);
			};
		});
	consoleObservableLogger.info(`resizeImage(data,mimeType)=${data},${mimeType}: database operation took ${Date.now() - startTime} ms`);
	}

	convertStringToUInt8Array(data: string): Uint8Array {
		const base64Data = data.includes(',') ? data.split(',')[1] : data;
		consoleObservableLogger.debug(`convertStringToUInt8Array(data=${data}): base64Data → ${base64Data}`);
		if (this.isValidBase64(base64Data)) {
			consoleObservableLogger.debug(`>>> Entering convertStringToUInt8Array(data=${data})`);
		consoleObservableLogger.debug(`<<< Exiting convertStringToUInt8Array(data=${data})`);
			return decodeBase64(base64Data).buffer;
		}
		return new TextEncoder().encode(data);
	}

	// Only used for URLs
	convertUint8ArrayToString(data: Uint8Array): string {
		consoleObservableLogger.debug(`>>> Entering convertUint8ArrayToString(data=${data})`);
		try {
			const decoder = new TextDecoder();
			consoleObservableLogger.debug(`convertUint8ArrayToString(data=${data}): decoder → ${decoder}`);
			const decodedString = decoder.decode(data);
			consoleObservableLogger.debug(`convertUint8ArrayToString(data=${data}): decodedString → ${decodedString}`);
			return decodedString;
		} catch {
			consoleObservableLogger.error(`Exception in convertUint8ArrayToString(data=${data}): (no error binding)`);
			consoleObservableLogger.debug(`<<< Exiting convertUint8ArrayToString(data=${data})`);
			return '';
		}
	}

	isValidBase64(str: string): boolean {
		try {
			decodeBase64(str);
			return true;
		} catch {
			return false;
		}
	}

	async createFileForMedia(fileService: IFileService, imagesFolder: URI, dataTransfer: Uint8Array, mimeType: string): Promise<URI | undefined> {
		const exists = await fileService.exists(imagesFolder);
		consoleObservableLogger.debug(`createFileForMedia(fileService=${fileService},imagesFolder=${imagesFolder},dataTransfer=${dataTransfer},mimeType=${mimeType}): exists → ${exists}`);
		if (!exists) {
			consoleObservableLogger.debug(`>>> Entering createFileForMedia(fileService=${fileService},imagesFolder=${imagesFolder},dataTransfer=${dataTransfer},mimeType=${mimeType})`);
			consoleObservableLogger.debug(`<<< Exiting createFileForMedia(fileService=${fileService},imagesFolder=${imagesFolder},dataTransfer=${dataTransfer},mimeType=${mimeType})`);
			await fileService.createFolder(imagesFolder);
		}

		const ext = mimeType.split('/')[1] || 'png';
		consoleObservableLogger.debug(`createFileForMedia(fileService=${fileService},imagesFolder=${imagesFolder},dataTransfer=${dataTransfer},mimeType=${mimeType}): ext → ${ext}`);
		const filename = `image-${Date.now()}.${ext}`;
		consoleObservableLogger.debug(`createFileForMedia(fileService=${fileService},imagesFolder=${imagesFolder},dataTransfer=${dataTransfer},mimeType=${mimeType}): filename → ${filename}`);
		const fileUri = joinPath(imagesFolder, filename);
		consoleObservableLogger.debug(`createFileForMedia(fileService=${fileService},imagesFolder=${imagesFolder},dataTransfer=${dataTransfer},mimeType=${mimeType}): fileUri → ${fileUri}`);

		const buffer = VSBuffer.wrap(dataTransfer);
		consoleObservableLogger.debug(`createFileForMedia(fileService=${fileService},imagesFolder=${imagesFolder},dataTransfer=${dataTransfer},mimeType=${mimeType}): buffer → ${buffer}`);
		await fileService.writeFile(fileUri, buffer);

		return fileUri;
	}

	async cleanupOldImages(fileService: IFileService, logService: ILogService, imagesFolder: URI): Promise<void> {
		const exists = await fileService.exists(imagesFolder);
		consoleObservableLogger.debug(`cleanupOldImages(fileService=${fileService},logService=${logService},imagesFolder=${imagesFolder}): exists → ${exists}`);
		if (!exists) {
			consoleObservableLogger.debug(`>>> Entering cleanupOldImages(fileService=${fileService},logService=${logService},imagesFolder=${imagesFolder})`);
			consoleObservableLogger.error(`Exception in cleanupOldImages(fileService=${fileService},logService=${logService},imagesFolder=${imagesFolder}): ${(err as Error).message}`, err);
			consoleObservableLogger.debug(`<<< Exiting cleanupOldImages(fileService=${fileService},logService=${logService},imagesFolder=${imagesFolder})`);
			return;
		}

		const duration = 7 * 24 * 60 * 60 * 1000; // 7 days
		const files = await fileService.resolve(imagesFolder);
		consoleObservableLogger.debug(`cleanupOldImages(fileService=${fileService},logService=${logService},imagesFolder=${imagesFolder}): files → ${files}`);
		if (!files.children) {
			return;
		}

		await Promise.all(files.children.map(async (file) => {
			try {
				const timestamp = this.getTimestampFromFilename(file.name);
				consoleObservableLogger.debug(`cleanupOldImages(fileService=${fileService},logService=${logService},imagesFolder=${imagesFolder}): timestamp → ${timestamp}`);
				if (timestamp && (Date.now() - timestamp > duration)) {
					await fileService.del(file.resource);
				}
			} catch (err) {
				logService.error('Failed to clean up old images', err);
			}
		}));
	}

	getTimestampFromFilename(filename: string): number | undefined {
		const match = filename.match(/image-(\d+)\./);
		consoleObservableLogger.debug(`getTimestampFromFilename(filename=${filename}): match → ${match}`);
		if (match) {
			consoleObservableLogger.debug(`>>> Entering getTimestampFromFilename(filename=${filename})`);
		consoleObservableLogger.debug(`<<< Exiting getTimestampFromFilename(filename=${filename})`);
			return parseInt(match[1], 10);
		}
		return undefined;
	}


}

registerSingleton(IImageResizeService, ImageResizeService, InstantiationType.Delayed);
