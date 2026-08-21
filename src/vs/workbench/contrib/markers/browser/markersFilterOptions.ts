/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IFilter, matchesFuzzy, matchesFuzzy2 } from '../../../../base/common/filters.js';
import { IExpression, splitGlobAware, getEmptyExpression, ParsedExpression, parse } from '../../../../base/common/glob.js';
import * as strings from '../../../../base/common/strings.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { URI } from '../../../../base/common/uri.js';
import { relativePath } from '../../../../base/common/resources.js';
import { TernarySearchTree } from '../../../../base/common/ternarySearchTree.js';
import { IUriIdentityService } from '../../../../platform/uriIdentity/common/uriIdentity.js';

const SOURCE_FILTER_REGEX = /(!)?@source:("[^"]*"|[^\s,]+)(\s*)/i;

export class ResourceGlobMatcher {

	private readonly globalExpression: ParsedExpression;
	private readonly expressionsByRoot: TernarySearchTree<URI, { root: URI; expression: ParsedExpression }>;

	constructor(
		globalExpression: IExpression,
		rootExpressions: { root: URI; expression: IExpression }[],
		uriIdentityService: IUriIdentityService
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(globalExpression=${globalExpression},rootExpressions=${rootExpressions},uriIdentityService=${uriIdentityService})`);
		this.globalExpression = parse(globalExpression);
		this.expressionsByRoot = TernarySearchTree.forUris<{ root: URI; expression: ParsedExpression }>(uri => uriIdentityService.extUri.ignorePathCasing(uri));
		for (const expression of rootExpressions) {
			this.expressionsByRoot.set(expression.root, { root: expression.root, expression: parse(expression.expression) });
			consoleObservableLogger.debug(`<<< Exiting constructor(globalExpression=${globalExpression},rootExpressions=${rootExpressions},uriIdentityService=${uriIdentityService})`);
		}
	}

	matches(resource: URI): boolean {
		const rootExpression = this.expressionsByRoot.findSubstr(resource);
		consoleObservableLogger.debug(`matches(resource=${resource}): rootExpression → ${rootExpression}`);
		if (rootExpression) {
			consoleObservableLogger.debug(`>>> Entering matches(resource=${resource})`);
			const path = relativePath(rootExpression.root, resource);
			if (path && !!rootExpression.expression(path)) {
				consoleObservableLogger.debug(`matches(resource=${resource}): path → ${path}`);
				return true;
			consoleObservableLogger.debug(`<<< Exiting matches(resource=${resource})`);
			}
		}
		return !!this.globalExpression(resource.path);
	}
}

export class FilterOptions {

	static readonly _filter: IFilter = matchesFuzzy2;
	static readonly _messageFilter: IFilter = matchesFuzzy;

	readonly showWarnings: boolean = false;
	readonly showErrors: boolean = false;
	readonly showInfos: boolean = false;
	readonly textFilter: { readonly text: string; readonly negate: boolean };
	readonly excludesMatcher: ResourceGlobMatcher;
	readonly includesMatcher: ResourceGlobMatcher;

	readonly includeSourceFilters: string[];
	readonly excludeSourceFilters: string[];

	static EMPTY(uriIdentityService: IUriIdentityService) { return new FilterOptions('', [], false, false, false, uriIdentityService); }

	constructor(
		readonly filter: string,
		filesExclude: { root: URI; expression: IExpression }[] | IExpression,
		showWarnings: boolean,
		showErrors: boolean,
		showInfos: boolean,
		uriIdentityService: IUriIdentityService
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(filter=${filter},filesExclude=${filesExclude},showWarnings=${showWarnings},showErrors=${showErrors},showInfos=${showInfos},uriIdentityService=${uriIdentityService})`);
		filter = filter.trim();
		this.showWarnings = showWarnings;
		this.showErrors = showErrors;
		consoleObservableLogger.debug(`constructor(filter=${filter},filesExclude=${filesExclude},showWarnings=${showWarnings},showErrors=${showErrors},showInfos=${showInfos},uriIdentityService=${uriIdentityService}): this.showWarnings → ${this.showWarnings}`);
		consoleObservableLogger.debug(`constructor(filter=${filter},filesExclude=${filesExclude},showWarnings=${showWarnings},showErrors=${showErrors},showInfos=${showInfos},uriIdentityService=${uriIdentityService}): this.showErrors → ${this.showErrors}`);
		consoleObservableLogger.debug(`constructor(filter=${filter},filesExclude=${filesExclude},showWarnings=${showWarnings},showErrors=${showErrors},showInfos=${showInfos},uriIdentityService=${uriIdentityService}): this.showInfos → ${this.showInfos}`);
		this.showInfos = showInfos;

		const filesExcludeByRoot = Array.isArray(filesExclude) ? filesExclude : [];
		consoleObservableLogger.debug(`constructor(filter=${filter},filesExclude=${filesExclude},showWarnings=${showWarnings},showErrors=${showErrors},showInfos=${showInfos},uriIdentityService=${uriIdentityService}): filesExcludeByRoot → ${filesExcludeByRoot}`);
		const excludesExpression: IExpression = Array.isArray(filesExclude) ? getEmptyExpression() : filesExclude;

		for (const { expression } of filesExcludeByRoot) {
			for (const pattern of Object.keys(expression)) {
				if (!pattern.endsWith('/**')) {
					// Append `/**` to pattern to match a parent folder #103631
					expression[`${strings.rtrim(pattern, '/')}/**`] = expression[pattern];
				}
			}
		}

		const includeSourceFilters: string[] = [];
		const excludeSourceFilters: string[] = [];
		let sourceMatch;
		while ((sourceMatch = SOURCE_FILTER_REGEX.exec(filter)) !== null) {
			const negate = !!sourceMatch[1];
			let source = sourceMatch[2];
			consoleObservableLogger.debug(`constructor(filter=${filter},filesExclude=${filesExclude},showWarnings=${showWarnings},showErrors=${showErrors},showInfos=${showInfos},uriIdentityService=${uriIdentityService}): source → ${source}`);
			// Remove quotes if present
			if (source.startsWith('"') && source.endsWith('"')) {
				source = source.slice(1, -1);
			}
			if (negate) {
				excludeSourceFilters.push(source.toLowerCase());
			} else {
				includeSourceFilters.push(source.toLowerCase());
			}
			// Remove the entire match (including trailing whitespace)
			filter = (filter.substring(0, sourceMatch.index) + filter.substring(sourceMatch.index + sourceMatch[0].length)).trim();
		}
		this.includeSourceFilters = includeSourceFilters;
		consoleObservableLogger.debug(`constructor(filter=${filter},filesExclude=${filesExclude},showWarnings=${showWarnings},showErrors=${showErrors},showInfos=${showInfos},uriIdentityService=${uriIdentityService}): filter → ${filter}`);
		consoleObservableLogger.debug(`constructor(filter=${filter},filesExclude=${filesExclude},showWarnings=${showWarnings},showErrors=${showErrors},showInfos=${showInfos},uriIdentityService=${uriIdentityService}): this.includeSourceFilters → ${this.includeSourceFilters}`);
		this.excludeSourceFilters = excludeSourceFilters;

		const negate = filter.startsWith('!');
		consoleObservableLogger.debug(`constructor(filter=${filter},filesExclude=${filesExclude},showWarnings=${showWarnings},showErrors=${showErrors},showInfos=${showInfos},uriIdentityService=${uriIdentityService}): negate → ${negate}`);
		consoleObservableLogger.debug(`constructor(filter=${filter},filesExclude=${filesExclude},showWarnings=${showWarnings},showErrors=${showErrors},showInfos=${showInfos},uriIdentityService=${uriIdentityService}): this.excludeSourceFilters → ${this.excludeSourceFilters}`);
		this.textFilter = { text: (negate ? strings.ltrim(filter, '!') : filter).trim(), negate };
		const includeExpression: IExpression = getEmptyExpression();

		if (filter) {
			const filters = splitGlobAware(filter, ',').map(s => s.trim()).filter(s => !!s.length);
			consoleObservableLogger.debug(`constructor(filter=${filter},filesExclude=${filesExclude},showWarnings=${showWarnings},showErrors=${showErrors},showInfos=${showInfos},uriIdentityService=${uriIdentityService}): filters → ${filters}`);
			for (const f of filters) {
				if (f.startsWith('!')) {
					const filterText = strings.ltrim(f, '!');
					consoleObservableLogger.debug(`constructor(filter=${filter},filesExclude=${filesExclude},showWarnings=${showWarnings},showErrors=${showErrors},showInfos=${showInfos},uriIdentityService=${uriIdentityService}): filterText → ${filterText}`);
					if (filterText) {
						this.setPattern(excludesExpression, filterText);
					}
				} else {
					this.setPattern(includeExpression, f);
				}
			}
		}

		this.excludesMatcher = new ResourceGlobMatcher(excludesExpression, filesExcludeByRoot, uriIdentityService);
		this.includesMatcher = new ResourceGlobMatcher(includeExpression, [], uriIdentityService);
	}

	matchesSourceFilters(markerSource: string | undefined): boolean {
		if (this.includeSourceFilters.length === 0 && this.excludeSourceFilters.length === 0) {
			consoleObservableLogger.debug(`>>> Entering matchesSourceFilters(markerSource=${markerSource})`);
			consoleObservableLogger.debug(`<<< Exiting matchesSourceFilters(markerSource=${markerSource})`);
			return true;
		}

		const source = markerSource?.toLowerCase();
		consoleObservableLogger.debug(`matchesSourceFilters(markerSource=${markerSource}): source → ${source}`);

		// Check negative filters first - if any match, exclude
		if (source && this.excludeSourceFilters.includes(source)) {
			return false;
		}

		// If there are positive filters, check if any match
		if (this.includeSourceFilters.length > 0) {
			return source ? this.includeSourceFilters.includes(source) : false;
		}

		return true;
	}

	private setPattern(expression: IExpression, pattern: string) {
		consoleObservableLogger.debug(`>>> Entering setPattern(expression=${expression},pattern=${pattern})`);
		if (pattern[0] === '.') {
			pattern = '*' + pattern; // convert ".js" to "*.js"
		}
		expression[`**/${pattern}/**`] = true;
		consoleObservableLogger.debug(`setPattern(expression=${expression},pattern=${pattern}): pattern → ${pattern}`);
		expression[`**/${pattern}`] = true;
		consoleObservableLogger.debug(`<<< Exiting setPattern(expression=${expression},pattern=${pattern})`);
	}
}
