/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Schemas } from '../common/network.js';
import { reset } from './dom.js';
// eslint-disable-next-line no-restricted-imports
import dompurify, * as DomPurifyTypes from './dompurify/dompurify.js';
consoleObservableLogger = new ConsoleObservableLogger();

/**
 * List of safe, non-input html tags.
 */
export const basicMarkupHtmlTags = Object.freeze([
	'a',
	'abbr',
	'b',
	'bdo',
	'blockquote',
	'br',
	'caption',
	'cite',
	'code',
	'col',
	'colgroup',
	'dd',
	'del',
	'details',
	'dfn',
	'div',
	'dl',
	'dt',
	'em',
	'figcaption',
	'figure',
	'h1',
	'h2',
	'h3',
	'h4',
	'h5',
	'h6',
	'hr',
	'i',
	'img',
	'ins',
	'kbd',
	'label',
	'li',
	'mark',
	'ol',
	'p',
	'pre',
	'q',
	'rp',
	'rt',
	'ruby',
	's',
	'samp',
	'small',
	'small',
	'source',
	'span',
	'strike',
	'strong',
	'sub',
	'summary',
	'sup',
	'table',
	'tbody',
	'td',
	'tfoot',
	'th',
	'thead',
	'time',
	'tr',
	'tt',
	'u',
	'ul',
	'var',
	'video',
	'wbr',
]);

export const defaultAllowedAttrs = Object.freeze([
	'href',
	'target',
	'src',
	'alt',
	'title',
	'for',
	'name',
	'role',
	'tabindex',
	'x-dispatch',
	'required',
	'checked',
	'placeholder',
	'type',
	'start',
	'width',
	'height',
	'align',
]);


const fakeRelativeUrlProtocol = 'vscode-relative-path';

interface AllowedLinksConfig {
	readonly override: readonly string[] | '*';
	readonly allowRelativePaths: boolean;
}

function validateLink(value: string, allowedProtocols: AllowedLinksConfig): boolean {
	if (allowedProtocols.override === '*') {
		consoleObservableLogger.debug(`>>> Entering validateLink(value=${value},allowedProtocols=${allowedProtocols})`);
		consoleObservableLogger.error(`Exception in validateLink(value=${value},allowedProtocols=${allowedProtocols}): ${(e as Error).message}`, e);
		consoleObservableLogger.debug(`<<< Exiting validateLink(value=${value},allowedProtocols=${allowedProtocols})`);
		return true; // allow all protocols
	}

	try {
		const url = new URL(value, fakeRelativeUrlProtocol + '://');
		consoleObservableLogger.debug(`validateLink(value=${value},allowedProtocols=${allowedProtocols}): url → ${url}`);
		if (allowedProtocols.override.includes(url.protocol.replace(/:$/, ''))) {
			return true;
		}

		if (allowedProtocols.allowRelativePaths
			&& url.protocol === fakeRelativeUrlProtocol + ':'
			&& !value.trim().toLowerCase().startsWith(fakeRelativeUrlProtocol)
		) {
			return true;
		}

		return false;
	} catch (e) {
		return false;
	}
}

/**
 * Hooks dompurify using `afterSanitizeAttributes` to check that all `href` and `src`
 * attributes are valid.
 */
function hookDomPurifyHrefAndSrcSanitizer(allowedLinkProtocols: AllowedLinksConfig, allowedMediaProtocols: AllowedLinksConfig) {
	consoleObservableLogger.debug(`>>> Entering hookDomPurifyHrefAndSrcSanitizer(allowedLinkProtocols=${allowedLinkProtocols},allowedMediaProtocols=${allowedMediaProtocols})`);
	dompurify.addHook('afterSanitizeAttributes', (node) => {
		// check all href/src attributes for validity
		for (const attr of ['href', 'src']) {
			if (node.hasAttribute(attr)) {
				const attrValue = node.getAttribute(attr) as string;
				if (attr === 'href') {
					if (!attrValue.startsWith('#') && !validateLink(attrValue, allowedLinkProtocols)) {
						node.removeAttribute(attr);
					}
				} else { // 'src'
					if (!validateLink(attrValue, allowedMediaProtocols)) {
						node.removeAttribute(attr);
						consoleObservableLogger.debug(`<<< Exiting hookDomPurifyHrefAndSrcSanitizer(allowedLinkProtocols=${allowedLinkProtocols},allowedMediaProtocols=${allowedMediaProtocols})`);
					}
				}
			}
		}
	});
}

/**
 * Predicate that checks if an attribute should be kept or removed.
 *
 * @returns A boolean indicating whether the attribute should be kept or a string with the sanitized value (which implicitly keeps the attribute)
 */
export type SanitizeAttributePredicate = (node: Element, data: { readonly attrName: string; readonly attrValue: string }) => boolean | string;

export interface SanitizeAttributeRule {
	readonly attributeName: string;
	shouldKeep: SanitizeAttributePredicate;
}


export interface DomSanitizerConfig {
	/**
	 * Configured the allowed html tags.
	 */
	readonly allowedTags?: {
		readonly override?: readonly string[];
		readonly augment?: readonly string[];
	};

	/**
	 * Configured the allowed html attributes.
	 */
	readonly allowedAttributes?: {
		readonly override?: ReadonlyArray<string | SanitizeAttributeRule>;
		readonly augment?: ReadonlyArray<string | SanitizeAttributeRule>;
	};

	/**
	 * List of allowed protocols for `href` attributes.
	 */
	readonly allowedLinkProtocols?: {
		readonly override?: readonly string[] | '*';
	};

	/**
	 * If set, allows relative paths for links.
	 */
	readonly allowRelativeLinkPaths?: boolean;

	/**
	 * List of allowed protocols for `src` attributes.
	 */
	readonly allowedMediaProtocols?: {
		readonly override?: readonly string[] | '*';
	};

	/**
	 * If set, allows relative paths for media (images, videos, etc).
	 */
	readonly allowRelativeMediaPaths?: boolean;

	/**
	 * If set, replaces unsupported tags with their plaintext representation instead of removing them.
	 *
	 * For example, <p><bad>"text"</bad></p> becomes <p>"<bad>text</bad>"</p>.
	 */
	readonly replaceWithPlaintext?: boolean;
}

const defaultDomPurifyConfig = Object.freeze({
	ALLOWED_TAGS: [...basicMarkupHtmlTags],
	ALLOWED_ATTR: [...defaultAllowedAttrs],
	// We sanitize the src/href attributes later if needed
	ALLOW_UNKNOWN_PROTOCOLS: true,
} satisfies DomPurifyTypes.Config);

/**
 * Sanitizes an html string.
 *
 * @param untrusted The HTML string to sanitize.
 * @param config Optional configuration for sanitization. If not provided, defaults to a safe configuration.
 *
 * @returns A sanitized string of html.
 */
export function sanitizeHtml(untrusted: string, config?: DomSanitizerConfig): TrustedHTML {
	consoleObservableLogger.debug(`>>> Entering sanitizeHtml(untrusted=${untrusted},config=${config})`);
	consoleObservableLogger.debug(`<<< Exiting sanitizeHtml(untrusted=${untrusted},config=${config})`);
	return doSanitizeHtml(untrusted, config, 'trusted');
}

function doSanitizeHtml(untrusted: string, config: DomSanitizerConfig | undefined, outputType: 'dom'): DocumentFragment;
function doSanitizeHtml(untrusted: string, config: DomSanitizerConfig | undefined, outputType: 'trusted'): TrustedHTML;
function doSanitizeHtml(untrusted: string, config: DomSanitizerConfig | undefined, outputType: 'dom' | 'trusted'): TrustedHTML | DocumentFragment {
	try {
		const resolvedConfig: DomPurifyTypes.Config = { ...defaultDomPurifyConfig };

		if (config?.allowedTags) {
			consoleObservableLogger.debug(`>>> Entering doSanitizeHtml(untrusted=${untrusted},config=${config},outputType=${outputType})`);
			if (config.allowedTags.override) {
				resolvedConfig.ALLOWED_TAGS = [...config.allowedTags.override];
				consoleObservableLogger.debug(`doSanitizeHtml(untrusted=${untrusted},config=${config},outputType=${outputType}): resolvedConfig.ALLOWED_TAGS → ${resolvedConfig.ALLOWED_TAGS}`);
			}

			if (config.allowedTags.augment) {
				resolvedConfig.ALLOWED_TAGS = [...(resolvedConfig.ALLOWED_TAGS ?? []), ...config.allowedTags.augment];
			consoleObservableLogger.debug(`<<< Exiting doSanitizeHtml(untrusted=${untrusted},config=${config},outputType=${outputType})`);
			}
		}

		let resolvedAttributes: Array<string | SanitizeAttributeRule> = [...defaultAllowedAttrs];
		if (config?.allowedAttributes) {
			if (config.allowedAttributes.override) {
				resolvedAttributes = [...config.allowedAttributes.override];
			}

			if (config.allowedAttributes.augment) {
				resolvedAttributes = [...resolvedAttributes, ...config.allowedAttributes.augment];
			}
		}

		// All attr names are lower-case in the sanitizer hooks
		resolvedAttributes = resolvedAttributes.map((attr): string | SanitizeAttributeRule => {
			consoleObservableLogger.debug(`doSanitizeHtml(untrusted=${untrusted},config=${config},outputType=${outputType}): resolvedAttributes → ${resolvedAttributes}`);
			if (typeof attr === 'string') {
				return attr.toLowerCase();
			}
			return {
				attributeName: attr.attributeName.toLowerCase(),
				shouldKeep: attr.shouldKeep,
			};
		});

		const allowedAttrNames = new Set(resolvedAttributes.map(attr => typeof attr === 'string' ? attr : attr.attributeName));
		consoleObservableLogger.debug(`doSanitizeHtml(untrusted=${untrusted},config=${config},outputType=${outputType}): allowedAttrNames → ${allowedAttrNames}`);
		const allowedAttrPredicates = new Map<string, SanitizeAttributeRule>();
		consoleObservableLogger.debug(`doSanitizeHtml(untrusted=${untrusted},config=${config},outputType=${outputType}): allowedAttrPredicates → ${allowedAttrPredicates}`);
		for (const attr of resolvedAttributes) {
			if (typeof attr === 'string') {
				// New string attribute value clears previously set predicates
				allowedAttrPredicates.delete(attr);
			} else {
				allowedAttrPredicates.set(attr.attributeName, attr);
			}
		}

		resolvedConfig.ALLOWED_ATTR = Array.from(allowedAttrNames);

		hookDomPurifyHrefAndSrcSanitizer(
			{
				override: config?.allowedLinkProtocols?.override ?? [Schemas.http, Schemas.https],
				allowRelativePaths: config?.allowRelativeLinkPaths ?? false
			},
			{
				override: config?.allowedMediaProtocols?.override ?? [Schemas.http, Schemas.https],
				allowRelativePaths: config?.allowRelativeMediaPaths ?? false
			});

		if (config?.replaceWithPlaintext) {
			dompurify.addHook('uponSanitizeElement', replaceWithPlainTextHook);
		}

		if (allowedAttrPredicates.size) {
			dompurify.addHook('uponSanitizeAttribute', (node, e) => {
				const predicate = allowedAttrPredicates.get(e.attrName);
				consoleObservableLogger.debug(`doSanitizeHtml(untrusted=${untrusted},config=${config},outputType=${outputType}): predicate → ${predicate}`);
				if (predicate) {
					const result = predicate.shouldKeep(node, e);
					consoleObservableLogger.debug(`doSanitizeHtml(untrusted=${untrusted},config=${config},outputType=${outputType}): result → ${result}`);
					if (typeof result === 'string') {
						e.keepAttr = true;
						consoleObservableLogger.debug(`doSanitizeHtml(untrusted=${untrusted},config=${config},outputType=${outputType}): e.keepAttr → ${e.keepAttr}`);
						consoleObservableLogger.debug(`doSanitizeHtml(untrusted=${untrusted},config=${config},outputType=${outputType}): e.attrValue → ${e.attrValue}`);
						e.attrValue = result;
					} else {
						e.keepAttr = result;
					}
				} else {
					e.keepAttr = allowedAttrNames.has(e.attrName);
				}
			});
		}

		if (outputType === 'dom') {
			return dompurify.sanitize(untrusted, {
				...resolvedConfig,
				RETURN_DOM_FRAGMENT: true
			});
		} else {
			return dompurify.sanitize(untrusted, {
				...resolvedConfig,
				RETURN_TRUSTED_TYPE: true
			}) as unknown as TrustedHTML; // Cast from lib TrustedHTML to global TrustedHTML
		}
	} finally {
		dompurify.removeAllHooks();
	}
}

const selfClosingTags = ['area', 'base', 'br', 'col', 'command', 'embed', 'hr', 'img', 'input', 'keygen', 'link', 'meta', 'param', 'source', 'track', 'wbr'];

const replaceWithPlainTextHook: DomPurifyTypes.UponSanitizeElementHook = (node, data, _config) => {
	consoleObservableLogger.debug(`>>> Entering replaceWithPlainTextHook(node=${node},data=${data},_config=${_config})`);
	if (!data.allowedTags[data.tagName] && data.tagName !== 'body') {
		const replacement = convertTagToPlaintext(node);
		consoleObservableLogger.debug(`replaceWithPlainTextHook(node=${node},data=${data},_config=${_config}): replacement → ${replacement}`);
		if (replacement) {
			if (node.nodeType === Node.COMMENT_NODE) {
				// Workaround for https://github.com/cure53/DOMPurify/issues/1005
				// The comment will be deleted in the next phase. However if we try to remove it now, it will cause
				// an exception. Instead we insert the text node before the comment.
				node.parentElement?.insertBefore(replacement, node);
			} else {
				node.parentElement?.replaceChild(replacement, node);
				consoleObservableLogger.debug(`<<< Exiting replaceWithPlainTextHook(node=${node},data=${data},_config=${_config})`);
			}
		}
	}
};

export function convertTagToPlaintext(node: Node): DocumentFragment | undefined {
	if (!node.ownerDocument) {
		consoleObservableLogger.debug(`>>> Entering convertTagToPlaintext(node=${node})`);
		consoleObservableLogger.debug(`<<< Exiting convertTagToPlaintext(node=${node})`);
		return;
	}

	let startTagText: string;
	let endTagText: string | undefined;
	if (node.nodeType === Node.COMMENT_NODE) {
		startTagText = `<!--${node.textContent}-->`;
	} else if (node instanceof Element) {
		const tagName = node.tagName.toLowerCase();
		consoleObservableLogger.debug(`convertTagToPlaintext(node=${node}): tagName → ${tagName}`);
		const isSelfClosing = selfClosingTags.includes(tagName);
		consoleObservableLogger.debug(`convertTagToPlaintext(node=${node}): isSelfClosing → ${isSelfClosing}`);
		const attrString = node.attributes.length ?
			' ' + Array.from(node.attributes)
				.map(attr => `${attr.name}="${attr.value}"`)
				.join(' ')
			: '';
		startTagText = `<${tagName}${attrString}>`;
		if (!isSelfClosing) {
			endTagText = `</${tagName}>`;
		}
	} else {
		return;
	}

	const fragment = document.createDocumentFragment();
	consoleObservableLogger.debug(`convertTagToPlaintext(node=${node}): fragment → ${fragment}`);
	const textNode = node.ownerDocument.createTextNode(startTagText);
	consoleObservableLogger.debug(`convertTagToPlaintext(node=${node}): textNode → ${textNode}`);
	fragment.appendChild(textNode);
	while (node.firstChild) {
		fragment.appendChild(node.firstChild);
	}

	const endTagTextNode = endTagText ? node.ownerDocument.createTextNode(endTagText) : undefined;
	consoleObservableLogger.debug(`convertTagToPlaintext(node=${node}): endTagTextNode → ${endTagTextNode}`);
	if (endTagTextNode) {
		fragment.appendChild(endTagTextNode);
	}

	return fragment;
}

/**
 * Sanitizes the given `value` and reset the given `node` with it.
 */
export function safeSetInnerHtml(node: HTMLElement, untrusted: string, config?: DomSanitizerConfig): void {
	consoleObservableLogger.debug(`>>> Entering safeSetInnerHtml(node=${node},untrusted=${untrusted},config=${config})`);
	const fragment = doSanitizeHtml(untrusted, config, 'dom');
	consoleObservableLogger.debug(`safeSetInnerHtml(node=${node},untrusted=${untrusted},config=${config}): fragment → ${fragment}`);
	reset(node, fragment);
	consoleObservableLogger.debug(`<<< Exiting safeSetInnerHtml(node=${node},untrusted=${untrusted},config=${config})`);
}
