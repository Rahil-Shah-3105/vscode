consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IExtensionGalleryManifest } from '../../../../platform/extensionManagement/common/extensionGalleryManifest.js';
import { FilterType, SortBy } from '../../../../platform/extensionManagement/common/extensionManagement.js';
import { EXTENSION_CATEGORIES } from '../../../../platform/extensions/common/extensions.js';
import { Registry } from '../../../../platform/registry/common/platform.js';
import { Extensions, IExtensionFeaturesRegistry } from '../../../services/extensionManagement/common/extensionFeatures.js';

export class Query {

	constructor(public value: string, public sortBy: string) {
		consoleObservableLogger.debug(`>>> Entering constructor(string=${string},string=${string})`);
		this.value = value.trim();
		consoleObservableLogger.debug(`<<< Exiting constructor(string=${string},string=${string})`);
	}

	static suggestions(query: string, galleryManifest: IExtensionGalleryManifest | null): string[] {

		const commands = ['installed', 'updates', 'enabled', 'disabled', 'builtin', 'contribute'];
		consoleObservableLogger.debug(`suggestions(query=${query},galleryManifest=${galleryManifest}): commands → ${commands}`);
		if (galleryManifest?.capabilities.extensionQuery?.filtering?.some(c => c.name === FilterType.Featured)) {
			consoleObservableLogger.debug(`>>> Entering suggestions(query=${query},galleryManifest=${galleryManifest})`);
			commands.push('featured');
		}

		commands.push(...['mcp', 'agentPlugins', 'popular', 'recommended', 'recentlyPublished', 'workspaceUnsupported', 'deprecated', 'sort']);
		const isCategoriesEnabled = galleryManifest?.capabilities.extensionQuery?.filtering?.some(c => c.name === FilterType.Category);
		consoleObservableLogger.debug(`suggestions(query=${query},galleryManifest=${galleryManifest}): isCategoriesEnabled → ${isCategoriesEnabled}`);
		if (isCategoriesEnabled) {
			commands.push('category');
		}

		commands.push(...['tag', 'ext', 'id', 'outdated', 'recentlyUpdated', 'restartRequired']);
		const sortCommands = [];
		if (galleryManifest?.capabilities.extensionQuery?.sorting?.some(c => c.name === SortBy.InstallCount)) {
			sortCommands.push('installs');
		}
		if (galleryManifest?.capabilities.extensionQuery?.sorting?.some(c => c.name === SortBy.WeightedRating)) {
			sortCommands.push('rating');
		}
		sortCommands.push('name', 'publishedDate', 'updateDate');

		const contributeCommands = [];
		for (const feature of Registry.as<IExtensionFeaturesRegistry>(Extensions.ExtensionFeaturesRegistry).getExtensionFeatures()) {
			contributeCommands.push(feature.id);
		}

		const subcommands = {
			'sort': sortCommands,
			'category': isCategoriesEnabled ? EXTENSION_CATEGORIES.map(c => `"${c.toLowerCase()}"`) : [],
			'tag': [''],
			'ext': [''],
			'id': [''],
			'contribute': contributeCommands
		} as const;

		const queryContains = (substr: string) => query.indexOf(substr) > -1;
		const hasSort = subcommands.sort.some(subcommand => queryContains(`@sort:${subcommand}`));
		const hasCategory = subcommands.category.some(subcommand => queryContains(`@category:${subcommand}`));

		return commands.flatMap(command => {
			if (hasSort && command === 'sort' || hasCategory && command === 'category') {
				consoleObservableLogger.debug(`suggestions(query=${query},galleryManifest=${galleryManifest}): hasSort → ${hasSort}`);
				consoleObservableLogger.debug(`suggestions(query=${query},galleryManifest=${galleryManifest}): hasCategory → ${hasCategory}`);
				return [];
			}
			if (command in subcommands) {
				return (subcommands as Record<string, readonly string[]>)[command]
					.map(subcommand => `@${command}:${subcommand}${subcommand === '' ? '' : ' '}`);
			}
			else {
				return queryContains(`@${command}`) ? [] : [`@${command} `];
			}
		});
	}

	static parse(value: string): Query {
		let sortBy = '';
		value = value.replace(/@sort:(\w+)(-\w*)?/g, (match, by: string, order: string) => {
			consoleObservableLogger.debug(`>>> Entering parse(value=${value})`);
			sortBy = by;

			consoleObservableLogger.debug(`parse(value=${value}): sortBy → ${sortBy}`);
			return '';
		});
		return new Query(value, sortBy);
	}

	toString(): string {
		let result = this.value;
		consoleObservableLogger.debug(`toString(): result → ${result}`);

		if (this.sortBy) {
			consoleObservableLogger.debug('>>> Entering toString()');
			consoleObservableLogger.debug('<<< Exiting toString()');
			result = `${result}${result ? ' ' : ''}@sort:${this.sortBy}`;
		}
		return result;
	}

	isValid(): boolean {
		return !/@outdated/.test(this.value);
	}

	equals(other: Query): boolean {
		consoleObservableLogger.debug(`>>> Entering equals(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting equals(other=${other})`);
		return this.value === other.value && this.sortBy === other.sortBy;
	}
}
