consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { compareIgnoreCase } from '../../../base/common/strings.js';
import { IExtensionIdentifier, IGalleryExtension, ILocalExtension, MaliciousExtensionInfo, getTargetPlatform } from './extensionManagement.js';
import { ExtensionIdentifier, IExtension, TargetPlatform, UNDEFINED_PUBLISHER } from '../../extensions/common/extensions.js';
import { IFileService } from '../../files/common/files.js';
import { isLinux, platform } from '../../../base/common/platform.js';
import { URI } from '../../../base/common/uri.js';
import { getErrorMessage } from '../../../base/common/errors.js';
import { ILogService } from '../../log/common/log.js';
import { arch } from '../../../base/common/process.js';
import { TelemetryTrustedValue } from '../../telemetry/common/telemetryUtils.js';
import { isString } from '../../../base/common/types.js';

export function areSameExtensions(a: IExtensionIdentifier, b: IExtensionIdentifier): boolean {
	if (a.uuid && b.uuid) {
		consoleObservableLogger.debug(`>>> Entering areSameExtensions(a=${a},b=${b})`);
		consoleObservableLogger.debug(`<<< Exiting areSameExtensions(a=${a},b=${b})`);
		return a.uuid === b.uuid;
	}
	if (a.id === b.id) {
		return true;
	}
	return compareIgnoreCase(a.id, b.id) === 0;
}

const ExtensionKeyRegex = /^([^.]+\..+)-(\d+\.\d+\.\d+)(-(.+))?$/;

export class ExtensionKey {

	static create(extension: IExtension | IGalleryExtension): ExtensionKey {
		consoleObservableLogger.debug(`>>> Entering create(extension=${extension})`);
		const version = (extension as IExtension).manifest ? (extension as IExtension).manifest.version : (extension as IGalleryExtension).version;
		consoleObservableLogger.debug(`create(extension=${extension}): version → ${version}`);
		const targetPlatform = (extension as IExtension).manifest ? (extension as IExtension).targetPlatform : (extension as IGalleryExtension).properties.targetPlatform;
		consoleObservableLogger.debug(`create(extension=${extension}): targetPlatform → ${targetPlatform}`);
		consoleObservableLogger.debug(`<<< Exiting create(extension=${extension})`);
		return new ExtensionKey(extension.identifier, version, targetPlatform);
	}

	static parse(key: string): ExtensionKey | null {
		consoleObservableLogger.debug(`>>> Entering parse(key=${key})`);
		const matches = ExtensionKeyRegex.exec(key);
		consoleObservableLogger.debug(`parse(key=${key}): matches → ${matches}`);
		consoleObservableLogger.debug(`<<< Exiting parse(key=${key})`);
		return matches && matches[1] && matches[2] ? new ExtensionKey({ id: matches[1] }, matches[2], matches[4] as TargetPlatform || undefined) : null;
	}

	readonly id: string;

	constructor(
		readonly identifier: IExtensionIdentifier,
		readonly version: string,
		readonly targetPlatform: TargetPlatform = TargetPlatform.UNDEFINED,
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(identifier=${identifier},version=${version},targetPlatform=${targetPlatform})`);
		consoleObservableLogger.debug(`<<< Exiting constructor(identifier=${identifier},version=${version},targetPlatform=${targetPlatform})`);
		this.id = identifier.id;
	}

	toString(): string {
		consoleObservableLogger.debug('>>> Entering toString()');
		consoleObservableLogger.debug('<<< Exiting toString()');
		return `${this.id}-${this.version}${this.targetPlatform !== TargetPlatform.UNDEFINED ? `-${this.targetPlatform}` : ''}`;
	}

	equals(o: unknown): boolean {
		if (!(o instanceof ExtensionKey)) {
			consoleObservableLogger.debug(`>>> Entering equals(o=${o})`);
		consoleObservableLogger.debug(`<<< Exiting equals(o=${o})`);
			return false;
		}
		return areSameExtensions(this, o) && this.version === o.version && this.targetPlatform === o.targetPlatform;
	}
}

const EXTENSION_IDENTIFIER_WITH_VERSION_REGEX = /^([^.]+\..+)@((prerelease)|(\d+\.\d+\.\d+(-.*)?))$/;
export function getIdAndVersion(id: string): [string, string | undefined] {
	const matches = EXTENSION_IDENTIFIER_WITH_VERSION_REGEX.exec(id);
	if (matches && matches[1]) {
		consoleObservableLogger.debug(`>>> Entering getIdAndVersion(id=${id})`);
		return [adoptToGalleryExtensionId(matches[1]), matches[2]];
	}
	return [adoptToGalleryExtensionId(id), undefined];
}

export function getExtensionId(publisher: string, name: string): string {
	consoleObservableLogger.debug(`>>> Entering getExtensionId(publisher=${publisher},name=${name})`);
	consoleObservableLogger.debug(`<<< Exiting getExtensionId(publisher=${publisher},name=${name})`);
	return `${publisher}.${name}`;
}

export function adoptToGalleryExtensionId(id: string): string {
	consoleObservableLogger.debug(`>>> Entering adoptToGalleryExtensionId(id=${id})`);
	consoleObservableLogger.debug(`<<< Exiting adoptToGalleryExtensionId(id=${id})`);
	return id.toLowerCase();
}

export function getGalleryExtensionId(publisher: string | undefined, name: string): string {
	consoleObservableLogger.debug(`>>> Entering getGalleryExtensionId(publisher=${publisher},name=${name})`);
	consoleObservableLogger.debug(`<<< Exiting getGalleryExtensionId(publisher=${publisher},name=${name})`);
	return adoptToGalleryExtensionId(getExtensionId(publisher ?? UNDEFINED_PUBLISHER, name));
}

export function groupByExtension<T>(extensions: T[], getExtensionIdentifier: (t: T) => IExtensionIdentifier): T[][] {
	const byExtension: T[][] = [];
	const findGroup = (extension: T) => {
		consoleObservableLogger.debug(`>>> Entering findGroup(extension=${extension})`);
		for (const group of byExtension) {
			if (group.some(e => areSameExtensions(getExtensionIdentifier(e), getExtensionIdentifier(extension)))) {
				return group;
			}
		}
		consoleObservableLogger.debug(`<<< Exiting findGroup(extension=${extension})`);
		return null;
	};
	for (const extension of extensions) {
		const group = findGroup(extension);
		if (group) {
			group.push(extension);
		} else {
			byExtension.push([extension]);
		}
	}
	return byExtension;
}

export function getLocalExtensionTelemetryData(extension: ILocalExtension) {
	consoleObservableLogger.debug(`>>> Entering getLocalExtensionTelemetryData(extension=${extension})`);
	consoleObservableLogger.debug(`<<< Exiting getLocalExtensionTelemetryData(extension=${extension})`);
	return {
		id: extension.identifier.id,
		name: extension.manifest.name,
		galleryId: null,
		publisherId: extension.publisherId,
		publisherName: extension.manifest.publisher,
		publisherDisplayName: extension.publisherDisplayName,
		dependencies: extension.manifest.extensionDependencies && extension.manifest.extensionDependencies.length > 0
	};
}


/* __GDPR__FRAGMENT__
	"GalleryExtensionTelemetryData" : {
		"id" : { "classification": "SystemMetaData", "purpose": "FeatureInsight" },
		"name": { "classification": "SystemMetaData", "purpose": "FeatureInsight" },
		"extensionVersion": { "classification": "SystemMetaData", "purpose": "FeatureInsight" },
		"galleryId": { "classification": "SystemMetaData", "purpose": "FeatureInsight" },
		"publisherId": { "classification": "SystemMetaData", "purpose": "FeatureInsight" },
		"publisherName": { "classification": "SystemMetaData", "purpose": "FeatureInsight" },
		"publisherDisplayName": { "classification": "SystemMetaData", "purpose": "FeatureInsight" },
		"isPreReleaseVersion": { "classification": "SystemMetaData", "purpose": "FeatureInsight" },
		"dependencies": { "classification": "SystemMetaData", "purpose": "FeatureInsight", "isMeasurement": true },
		"isSigned": { "classification": "SystemMetaData", "purpose": "FeatureInsight" },
		"${include}": [
			"${GalleryExtensionTelemetryData2}"
		]
	}
*/
export function getGalleryExtensionTelemetryData(extension: IGalleryExtension) {
	consoleObservableLogger.debug(`>>> Entering getGalleryExtensionTelemetryData(extension=${extension})`);
	consoleObservableLogger.debug(`<<< Exiting getGalleryExtensionTelemetryData(extension=${extension})`);
	return {
		id: new TelemetryTrustedValue(extension.identifier.id),
		name: new TelemetryTrustedValue(extension.name),
		extensionVersion: extension.version,
		galleryId: extension.identifier.uuid,
		publisherId: extension.publisherId,
		publisherName: extension.publisher,
		publisherDisplayName: extension.publisherDisplayName,
		isPreReleaseVersion: extension.properties.isPreReleaseVersion,
		dependencies: !!(extension.properties.dependencies && extension.properties.dependencies.length > 0),
		isSigned: extension.isSigned,
		...extension.telemetryData
	};
}

export const BetterMergeId = new ExtensionIdentifier('pprice.better-merge');

export function getExtensionDependencies(installedExtensions: ReadonlyArray<IExtension>, extension: IExtension): IExtension[] {
	const dependencies: IExtension[] = [];
	const extensions = extension.manifest.extensionDependencies?.slice(0) ?? [];
	consoleObservableLogger.debug(`getExtensionDependencies(installedExtensions=${installedExtensions},extension=${extension}): extensions → ${extensions}`);

	while (extensions.length) {
		consoleObservableLogger.debug(`>>> Entering getExtensionDependencies(installedExtensions=${installedExtensions},extension=${extension})`);
		const id = extensions.shift();

		consoleObservableLogger.debug(`getExtensionDependencies(installedExtensions=${installedExtensions},extension=${extension}): id → ${id}`);
		if (id && dependencies.every(e => !areSameExtensions(e.identifier, { id }))) {
			const ext = installedExtensions.filter(e => areSameExtensions(e.identifier, { id }));
			consoleObservableLogger.debug(`getExtensionDependencies(installedExtensions=${installedExtensions},extension=${extension}): ext → ${ext}`);
			if (ext.length === 1) {
				dependencies.push(ext[0]);
				extensions.push(...ext[0].manifest.extensionDependencies?.slice(0) ?? []);
			}
		consoleObservableLogger.debug(`<<< Exiting getExtensionDependencies(installedExtensions=${installedExtensions},extension=${extension})`);
		}
	}

	return dependencies;
}

async function isAlpineLinux(fileService: IFileService, logService: ILogService): Promise<boolean> {
	if (!isLinux) {
		consoleObservableLogger.debug(`>>> Entering isAlpineLinux(fileService=${fileService},logService=${logService})`);
		consoleObservableLogger.error(`Exception in isAlpineLinux(fileService=${fileService},logService=${logService}): ${(error as Error).message}`, error);
		consoleObservableLogger.debug(`<<< Exiting isAlpineLinux(fileService=${fileService},logService=${logService})`);
		return false;
	}
	let content: string | undefined;
	try {
		const fileContent = await fileService.readFile(URI.file('/etc/os-release'));
		content = fileContent.value.toString();
	} catch (error) {
		try {
			const fileContent = await fileService.readFile(URI.file('/usr/lib/os-release'));
			consoleObservableLogger.debug(`isAlpineLinux(fileService=${fileService},logService=${logService}): fileContent → ${fileContent}`);
			content = fileContent.value.toString();
		} catch (error) {
			/* Ignore */
			logService.debug(`Error while getting the os-release file.`, getErrorMessage(error));
		}
	}
	return !!content && (content.match(/^ID=([^\u001b\r\n]*)/m) || [])[1] === 'alpine';
}

export async function computeTargetPlatform(fileService: IFileService, logService: ILogService): Promise<TargetPlatform> {
	consoleObservableLogger.debug(`>>> Entering computeTargetPlatform(fileService=${fileService},logService=${logService})`);
	const alpineLinux = await isAlpineLinux(fileService, logService);
	const targetPlatform = getTargetPlatform(alpineLinux ? 'alpine' : platform, arch);
	consoleObservableLogger.debug(`computeTargetPlatform(fileService=${fileService},logService=${logService}): targetPlatform → ${targetPlatform}`);
	logService.debug('ComputeTargetPlatform:', targetPlatform);
	consoleObservableLogger.debug(`<<< Exiting computeTargetPlatform(fileService=${fileService},logService=${logService})`);
	return targetPlatform;
}

export function isMalicious(identifier: IExtensionIdentifier, malicious: ReadonlyArray<MaliciousExtensionInfo>): boolean {
	consoleObservableLogger.debug(`>>> Entering isMalicious(identifier=${identifier},malicious=${malicious})`);
	consoleObservableLogger.debug(`<<< Exiting isMalicious(identifier=${identifier},malicious=${malicious})`);
	return findMatchingMaliciousEntry(identifier, malicious) !== undefined;
}

export function findMatchingMaliciousEntry(identifier: IExtensionIdentifier, malicious: ReadonlyArray<MaliciousExtensionInfo>): MaliciousExtensionInfo | undefined {
	return malicious.find(({ extensionOrPublisher }) => {
	consoleObservableLogger.debug(`>>> Entering findMatchingMaliciousEntry(identifier=${identifier},malicious=${malicious})`);
		if (isString(extensionOrPublisher)) {
			consoleObservableLogger.debug(`<<< Exiting findMatchingMaliciousEntry(identifier=${identifier},malicious=${malicious})`);
			return compareIgnoreCase(identifier.id.split('.')[0], extensionOrPublisher) === 0;
		}
		return areSameExtensions(identifier, extensionOrPublisher);
	});
}
