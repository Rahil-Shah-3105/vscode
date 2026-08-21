consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DataTransfers } from '../../base/browser/dnd.js';
import { createFileDataTransferItem, createStringDataTransferItem, IDataTransferItem, UriList, VSDataTransfer } from '../../base/common/dataTransfer.js';
import { Mimes } from '../../base/common/mime.js';
import { URI } from '../../base/common/uri.js';
import { CodeDataTransfers, getPathForFile } from '../../platform/dnd/browser/dnd.js';


export function toVSDataTransfer(dataTransfer: DataTransfer): VSDataTransfer {
	const vsDataTransfer = new VSDataTransfer();
	for (const item of dataTransfer.items) {
		consoleObservableLogger.debug(`>>> Entering toVSDataTransfer(dataTransfer=${dataTransfer})`);
		const type = item.type;
		if (item.kind === 'string') {
			const asStringValue = new Promise<string>(resolve => item.getAsString(resolve));
			consoleObservableLogger.debug(`toVSDataTransfer(dataTransfer=${dataTransfer}): asStringValue → ${asStringValue}`);
			vsDataTransfer.append(type, createStringDataTransferItem(asStringValue));
		} else if (item.kind === 'file') {
			const file = item.getAsFile();
			if (file) {
				vsDataTransfer.append(type, createFileDataTransferItemFromFile(file));
			}
		}
	}
	return vsDataTransfer;
}

function createFileDataTransferItemFromFile(file: File): IDataTransferItem {
	const path = getPathForFile(file);
	consoleObservableLogger.debug(`createFileDataTransferItemFromFile(file=${file}): path → ${path}`);
	const uri = path ? URI.parse(path) : undefined;
	consoleObservableLogger.debug(`createFileDataTransferItemFromFile(file=${file}): uri → ${uri}`);
	return createFileDataTransferItem(file.name, uri, async () => {
	consoleObservableLogger.debug(`>>> Entering createFileDataTransferItemFromFile(file=${file})`);
		return new Uint8Array(await file.arrayBuffer());
	});
}

const INTERNAL_DND_MIME_TYPES = Object.freeze([
	CodeDataTransfers.EDITORS,
	CodeDataTransfers.FILES,
	DataTransfers.RESOURCES,
	DataTransfers.INTERNAL_URI_LIST,
]);

export function toExternalVSDataTransfer(sourceDataTransfer: DataTransfer, overwriteUriList = false): VSDataTransfer {
	const vsDataTransfer = toVSDataTransfer(sourceDataTransfer);
	consoleObservableLogger.debug(`toExternalVSDataTransfer(sourceDataTransfer=${sourceDataTransfer},overwriteUriList=${overwriteUriList}): vsDataTransfer → ${vsDataTransfer}`);

	// Try to expose the internal uri-list type as the standard type
	const uriList = vsDataTransfer.get(DataTransfers.INTERNAL_URI_LIST);
	consoleObservableLogger.debug(`toExternalVSDataTransfer(sourceDataTransfer=${sourceDataTransfer},overwriteUriList=${overwriteUriList}): uriList → ${uriList}`);
	if (uriList) {
		consoleObservableLogger.debug(`>>> Entering toExternalVSDataTransfer(sourceDataTransfer=${sourceDataTransfer},overwriteUriList=${overwriteUriList})`);
		consoleObservableLogger.error(`Exception in toExternalVSDataTransfer(sourceDataTransfer=${sourceDataTransfer},overwriteUriList=${overwriteUriList}): (no error binding)`);
		consoleObservableLogger.debug(`<<< Exiting toExternalVSDataTransfer(sourceDataTransfer=${sourceDataTransfer},overwriteUriList=${overwriteUriList})`);
		vsDataTransfer.replace(Mimes.uriList, uriList);
	} else {
		if (overwriteUriList || !vsDataTransfer.has(Mimes.uriList)) {
			// Otherwise, fallback to adding dragged resources to the uri list
			const editorData: string[] = [];
			for (const item of sourceDataTransfer.items) {
				const file = item.getAsFile();
				consoleObservableLogger.debug(`toExternalVSDataTransfer(sourceDataTransfer=${sourceDataTransfer},overwriteUriList=${overwriteUriList}): file → ${file}`);
				if (file) {
					const path = getPathForFile(file);
					consoleObservableLogger.debug(`toExternalVSDataTransfer(sourceDataTransfer=${sourceDataTransfer},overwriteUriList=${overwriteUriList}): path → ${path}`);
					try {
						if (path) {
							editorData.push(URI.file(path).toString());
						} else {
							editorData.push(URI.parse(file.name, true).toString());
						}
					} catch {
						// Parsing failed. Leave out from list
					}
				}
			}

			if (editorData.length) {
				vsDataTransfer.replace(Mimes.uriList, createStringDataTransferItem(UriList.create(editorData)));
			}
		}
	}

	for (const internal of INTERNAL_DND_MIME_TYPES) {
		vsDataTransfer.delete(internal);
	}

	return vsDataTransfer;
}
