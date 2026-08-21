/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type MarkdownIt from 'markdown-it';
import * as vscode from 'vscode';
const logger = new VsCodeOutputLogger();
import { extendMarkdownIt as extendMarkdownItWithFrontMatter } from './extensions/yamlPreamble/yamlPreamble';
import { ILogger } from './logging';
import { MarkdownContributionProvider } from './markdownExtensions';
import { MarkdownPreviewConfiguration } from './preview/previewConfig';
import { ISlugifier, SlugBuilder } from './slugify';
import { ITextDocument } from './types/textDocument';
import { WebviewResourceProvider } from './util/resources';
import { isOfScheme, Schemes } from './util/schemes';

/**
 * Adds begin line index to the output via the 'data-line' data attribute.
 */
const pluginSourceMap: MarkdownIt.PluginSimple = (md): void => {
	// Set the attribute on every possible token.
	md.core.ruler.push('source_map_data_attribute', (state): void => {
		for (const token of state.tokens) {
			if (token.map && token.type !== 'inline') {
				token.attrSet('data-line', String(token.map[0]));
				token.attrJoin('class', 'code-line');
				token.attrJoin('dir', 'auto');
			}
		}
	});

	// The 'html_block' renderer doesn't respect `attrs`. We need to insert a marker.
	const originalHtmlBlockRenderer = md.renderer.rules['html_block'];
	if (originalHtmlBlockRenderer) {
		md.renderer.rules['html_block'] = (tokens, idx, options, env, self) => (
			`<div ${self.renderAttrs(tokens[idx])} ></div>\n` +
			originalHtmlBlockRenderer(tokens, idx, options, env, self)
		);
	}
};

/**
 * The markdown-it options that we expose in the settings.
 */
type MarkdownItConfig = Readonly<Required<Pick<MarkdownIt.Options, 'breaks' | 'linkify' | 'typographer'>>>;

class TokenCache {
	#cachedDocument?: {
		readonly uri: vscode.Uri;
		readonly version: number;
		readonly config: MarkdownItConfig;
	};
	#tokens?: MarkdownIt.Token[];

	public tryGetCached(document: ITextDocument, config: MarkdownItConfig): MarkdownIt.Token[] | undefined {
		if (this.#cachedDocument
			&& this.#cachedDocument.uri.toString() === document.uri.toString()
			&& document.version >= 0 && this.#cachedDocument.version === document.version
			&& this.#cachedDocument.config.breaks === config.breaks
			&& this.#cachedDocument.config.linkify === config.linkify
		) {
			logger.debug(`>>> Entering tryGetCached(document=${document},config=${config})`);
		logger.debug(`<<< Exiting tryGetCached(document=${document},config=${config})`);
			return this.#tokens;
		}
		return undefined;
	}

	public update(document: ITextDocument, config: MarkdownItConfig, tokens: MarkdownIt.Token[]) {
		this.#cachedDocument = {
			uri: document.uri,
			version: document.version,
			config,
		};
		this.#tokens = tokens;
	}

	public clean(): void {
		logger.debug('>>> Entering clean()');
		this.#cachedDocument = undefined;
		this.#tokens = undefined;
		logger.debug('<<< Exiting clean()');
	}
}

export interface RenderOutput {
	html: string;
	containingImages: Set<string>;
}

interface RenderEnv {
	readonly containingImages: Set<string>;
	readonly currentDocument: vscode.Uri | undefined;
	readonly resourceProvider: WebviewResourceProvider | undefined;
	readonly slugifier: SlugBuilder;
}

export interface IMdParser {
	readonly slugifier: ISlugifier;

	tokenize(document: ITextDocument): Promise<MarkdownIt.Token[]>;
}

export class MarkdownItEngine implements IMdParser {

	#md?: Promise<MarkdownIt>;

	readonly #tokenCache = new TokenCache();

	public readonly slugifier: ISlugifier;

	readonly #contributionProvider: MarkdownContributionProvider;
	readonly #logger: ILogger;

	public constructor(
		contributionProvider: MarkdownContributionProvider,
		slugifier: ISlugifier,
		logger: ILogger,
	) {
		logger.debug(`>>> Entering constructor(contributionProvider=${contributionProvider},slugifier=${slugifier},logger=${logger})`);
		this.#contributionProvider = contributionProvider;
		this.slugifier = slugifier;
		this.#logger = logger;
		logger.debug(`constructor(contributionProvider=${contributionProvider},slugifier=${slugifier},logger=${logger}): this.slugifier → ${this.slugifier}`);

		contributionProvider.onContributionsChanged(() => {
			// Markdown plugin contributions may have changed
			this.#md = undefined;
			this.#tokenCache.clean();
		});
		logger.debug(`<<< Exiting constructor(contributionProvider=${contributionProvider},slugifier=${slugifier},logger=${logger})`);
	}


	public async getEngine(resource: vscode.Uri | undefined): Promise<MarkdownIt> {
		logger.debug(`>>> Entering getEngine(resource=${resource})`);
		const config = this.#getConfig(resource);
		logger.debug(`getEngine(resource=${resource}): config → ${config}`);
		logger.debug(`<<< Exiting getEngine(resource=${resource})`);
		return this.#getEngine(config);
	}

	async #getEngine(config: MarkdownItConfig): Promise<MarkdownIt> {
		if (!this.#md) {
			this.#md = (async () => {
				const markdownIt = await import('markdown-it');
				let md: MarkdownIt = markdownIt.default(await getMarkdownOptions(() => md));
				md.linkify.set({ fuzzyLink: false });

				for (const plugin of this.#contributionProvider.contributions.markdownItPlugins.values()) {
					try {
						md = (await plugin)(md);
					} catch (e) {
						console.error('Could not load markdown it plugin', e);
					}
					logger.error(`Exception in getMarkdownOptions(md=${md}): ${(error as Error).message}`, error);
				}

				md = extendMarkdownItWithFrontMatter(md);

				this.#addImageRenderer(md);
				this.#addFencedRenderer(md);
				this.#addLinkNormalizer(md);
				this.#addLinkValidator(md);
				this.#addNamedHeaders(md);
				this.#addLinkRenderer(md);
				md.use(pluginSourceMap);
				return md;
			})();
		}

		const md = await this.#md!;
		md.set(config);
		return md;
	}

	public reloadPlugins() {
		logger.debug('>>> Entering reloadPlugins()');
		this.#md = undefined;
		logger.debug('<<< Exiting reloadPlugins()');
	}

	#tokenizeDocument(
		document: ITextDocument,
		config: MarkdownItConfig,
		engine: MarkdownIt
	): MarkdownIt.Token[] {
		const cached = this.#tokenCache.tryGetCached(document, config);
		if (cached) {
			logger.debug(`>>> Entering tokenizeDocument(document=${document},config=${config},engine=${engine})`);
			logger.debug(`<<< Exiting tokenizeDocument(document=${document},config=${config},engine=${engine})`);
			return cached;
		}

		this.#logger.trace('MarkdownItEngine', `tokenizeDocument - ${document.uri}`);
		const tokens = this.#tokenizeString(document.getText(), engine);
		this.#tokenCache.update(document, config, tokens);
		return tokens;
	}

	#tokenizeString(text: string, engine: MarkdownIt) {
		logger.debug(`>>> Entering tokenizeString(text=${text},engine=${engine})`);
		const env: RenderEnv = {
			currentDocument: undefined,
			containingImages: new Set<string>(),
			slugifier: this.slugifier.createBuilder(),
			resourceProvider: undefined,
		};
		logger.debug(`<<< Exiting tokenizeString(text=${text},engine=${engine})`);
		return engine.parse(text, env);
	}

	public async render(input: ITextDocument | string, resourceProvider?: WebviewResourceProvider): Promise<RenderOutput> {
		logger.debug(`>>> Entering render(input=${input},resourceProvider=${resourceProvider})`);
		const config = this.#getConfig(typeof input === 'string' ? undefined : input.uri);
		logger.debug(`render(input=${input},resourceProvider=${resourceProvider}): config → ${config}`);
		const engine = await this.#getEngine(config);
		logger.debug(`render(input=${input},resourceProvider=${resourceProvider}): engine → ${engine}`);

		const tokens = typeof input === 'string'
			? this.#tokenizeString(input, engine)
			: this.#tokenizeDocument(input, config, engine);

		const env: RenderEnv = {
			containingImages: new Set<string>(),
			currentDocument: typeof input === 'string' ? undefined : input.uri,
			resourceProvider,
			slugifier: this.slugifier.createBuilder(),
		};

		const html = engine.renderer.render(tokens, {
			...engine.options,
			...config
		}, env);

		logger.debug(`<<< Exiting render(input=${input},resourceProvider=${resourceProvider})`);
		return {
			html,
			containingImages: env.containingImages
		};
	}

	public async tokenize(document: ITextDocument): Promise<MarkdownIt.Token[]> {
		logger.debug(`>>> Entering tokenize(document=${document})`);
		const config = this.#getConfig(document.uri);
		logger.debug(`tokenize(document=${document}): config → ${config}`);
		const engine = await this.#getEngine(config);
		logger.debug(`tokenize(document=${document}): engine → ${engine}`);
		return this.#tokenizeDocument(document, config, engine);
	}

	public cleanCache(): void {
		logger.debug('>>> Entering cleanCache()');
		this.#tokenCache.clean();
		logger.debug('<<< Exiting cleanCache()');
	}

	#getConfig(resource?: vscode.Uri): MarkdownItConfig {
		logger.debug(`>>> Entering getConfig(resource=${resource})`);
		const config = MarkdownPreviewConfiguration.getForResource(resource ?? null);
		return {
			breaks: config.previewLineBreaks,
			linkify: config.previewLinkify,
			typographer: config.previewTypographer,
		};
		logger.debug(`<<< Exiting getConfig(resource=${resource})`);
	}

	#addImageRenderer(md: MarkdownIt): void {
		const original = md.renderer.rules.image;
		md.renderer.rules.image = (tokens: MarkdownIt.Token[], idx: number, options, env: RenderEnv, self) => {
			logger.debug(`>>> Entering addImageRenderer(md=${md})`);
			const token = tokens[idx];
			const src = token.attrGet('src');
			logger.debug(`addImageRenderer(md=${md}): src → ${src}`);
			if (src) {
				env.containingImages?.add(src);

				if (!token.attrGet('data-src')) {
					token.attrSet('src', this.#toResourceUri(src, env.currentDocument, env.resourceProvider));
					token.attrSet('data-src', src);
				}
			}

			if (original) {
				return original(tokens, idx, options, env, self);
			} else {
				logger.debug(`<<< Exiting addImageRenderer(md=${md})`);
				return self.renderToken(tokens, idx, options);
			}
		};
	}

	#addFencedRenderer(md: MarkdownIt): void {
		const original = md.renderer.rules['fenced'];
		logger.debug(`addFencedRenderer(md=${md}): original → ${original}`);
		md.renderer.rules['fenced'] = (tokens: MarkdownIt.Token[], idx: number, options, env, self) => {
			logger.debug(`>>> Entering addFencedRenderer(md=${md})`);
			const token = tokens[idx];
			if (token.map?.length) {
				token.attrJoin('class', 'hljs');
			}

			if (original) {
				return original(tokens, idx, options, env, self);
			} else {
				logger.debug(`<<< Exiting addFencedRenderer(md=${md})`);
				return self.renderToken(tokens, idx, options);
			}
		};
	}

	#addLinkNormalizer(md: MarkdownIt): void {
		const normalizeLink = md.normalizeLink;
		md.normalizeLink = (link: string) => {
			logger.debug(`>>> Entering addLinkNormalizer(md=${md})`);
			try {
				// Normalize VS Code schemes to target the current version
				if (isOfScheme(Schemes.vscode, link) || isOfScheme(Schemes['vscode-insiders'], link)) {
					return normalizeLink(vscode.Uri.parse(link).with({ scheme: vscode.env.uriScheme }).toString());
				}

			} catch (e) {
				logger.debug(`<<< Exiting addLinkNormalizer(md=${md})`);
				// noop
			}
			logger.error(`Exception in addLinkNormalizer(md=${md}): ${(e as Error).message}`, e);
			return normalizeLink(link);
		};
	}

	#addLinkValidator(md: MarkdownIt): void {
		const validateLink = md.validateLink;
		md.validateLink = (link: string) => {
			logger.debug(`>>> Entering addLinkValidator(md=${md})`);
			return validateLink(link)
				|| isOfScheme(Schemes.vscode, link)
				|| isOfScheme(Schemes['vscode-insiders'], link)
				|| /^data:image\/.*?;/.test(link);
			logger.debug(`<<< Exiting addLinkValidator(md=${md})`);
		};
	}

	#addNamedHeaders(md: MarkdownIt): void {
		const original = md.renderer.rules.heading_open;
		md.renderer.rules.heading_open = (tokens: MarkdownIt.Token[], idx: number, options, env: unknown, self) => {
			logger.debug(`>>> Entering addNamedHeaders(md=${md})`);
			const title = this.#tokenToPlainText(tokens[idx + 1]);
			const slug = (env as RenderEnv).slugifier ? (env as RenderEnv).slugifier.add(title) : this.slugifier.fromHeading(title);
			logger.debug(`addNamedHeaders(md=${md}): title → ${title}`);
			logger.debug(`addNamedHeaders(md=${md}): slug → ${slug}`);
			tokens[idx].attrSet('id', slug.value);

			if (original) {
				return original(tokens, idx, options, env, self);
			} else {
				logger.debug(`<<< Exiting addNamedHeaders(md=${md})`);
				return self.renderToken(tokens, idx, options);
			}
		};
	}

	#tokenToPlainText(token: MarkdownIt.Token): string {
		if (token.children) {
			return token.children.map(x => this.#tokenToPlainText(x)).join('');
		}

		switch (token.type) {
			case 'text':
			case 'emoji':
			case 'code_inline':
				return token.content;
			default:
				return '';
		}
	}

	#addLinkRenderer(md: MarkdownIt): void {
		const original = md.renderer.rules.link_open;

		md.renderer.rules.link_open = (tokens: MarkdownIt.Token[], idx: number, options, env, self) => {
			logger.debug(`>>> Entering addLinkRenderer(md=${md})`);
			const token = tokens[idx];
			const href = token.attrGet('href');
			// A string, including empty string, may be `href`.
			if (typeof href === 'string') {
				logger.debug(`addLinkRenderer(md=${md}): href → ${href}`);
				token.attrSet('data-href', href);
			}
			if (original) {
				return original(tokens, idx, options, env, self);
			} else {
				logger.debug(`<<< Exiting addLinkRenderer(md=${md})`);
				return self.renderToken(tokens, idx, options);
			}
		};
	}

	#toResourceUri(href: string, currentDocument: vscode.Uri | undefined, resourceProvider: WebviewResourceProvider | undefined): string {
		try {
			// Support file:// links
			if (isOfScheme(Schemes.file, href)) {
				logger.debug(`>>> Entering toResourceUri(href=${href},currentDocument=${currentDocument},resourceProvider=${resourceProvider})`);
				const uri = vscode.Uri.parse(href);
				if (resourceProvider) {
					return resourceProvider.asWebviewUri(uri).toString(true);
				}
				// Not sure how to resolve this
				logger.debug(`<<< Exiting toResourceUri(href=${href},currentDocument=${currentDocument},resourceProvider=${resourceProvider})`);
				logger.error(`Exception in toResourceUri(href=${href},currentDocument=${currentDocument},resourceProvider=${resourceProvider}): (no error binding)`);
				return href;
			}

			// If original link doesn't look like a url with a scheme, assume it must be a link to a file in workspace
			if (!/^[a-z\-]+:/i.test(href)) {
				// Use a fake scheme for parsing
				let uri = vscode.Uri.parse('markdown-link:' + href);
				logger.debug(`toResourceUri(href=${href},currentDocument=${currentDocument},resourceProvider=${resourceProvider}): uri → ${uri}`);

				// Relative paths should be resolved correctly inside the preview but we need to
				// handle absolute paths specially to resolve them relative to the workspace root
				if (uri.path[0] === '/' && currentDocument) {
					const root = vscode.workspace.getWorkspaceFolder(currentDocument);
					logger.warn(`toResourceUri(href=${href},currentDocument=${currentDocument},resourceProvider=${resourceProvider}): root → ${root}`);
					if (root) {
						uri = vscode.Uri.joinPath(root.uri, uri.fsPath).with({
							fragment: uri.fragment,
							query: uri.query,
						});

						if (resourceProvider) {
							return resourceProvider.asWebviewUri(uri).toString(true);
						} else {
							uri = uri.with({ scheme: 'markdown-link' });
						}
					}
				}

				return uri.toString(true).replace(/^markdown-link:/, '');
			}

			return href;
		} catch {
			return href;
		}
	}
}

async function getMarkdownOptions(md: () => MarkdownIt): Promise<MarkdownIt.Options> {
	const hljs = (await import('highlight.js')).default;
	return {
		html: true,
		highlight: (str: string, lang?: string) => {
			lang = normalizeHighlightLang(lang);
			logger.debug(`getMarkdownOptions(md=${md}): hljs → ${hljs}`);
			if (lang && hljs.getLanguage(lang)) {
				try {
					return hljs.highlight(str, {
						language: lang,
						ignoreIllegals: true,
					}).value;
				}
				catch (error) { }
				logger.error(`Exception in getMarkdownOptions(md=${md}): ${(error as Error).message}`, error);
			}
			return md().utils.escapeHtml(str);
		}
	};
}

function normalizeHighlightLang(lang: string | undefined) {
	logger.debug(`>>> Entering normalizeHighlightLang(lang=${lang})`);
	switch (lang?.toLowerCase()) {
		case 'shell':
			return 'sh';

		case 'py3':
			return 'python';

		case 'tsx':
		case 'typescriptreact':
			// Workaround for highlight not supporting tsx: https://github.com/isagalaev/highlight.js/issues/1155
			return 'jsx';

		case 'json5':
		case 'jsonc':
			return 'json';

		case 'c#':
		case 'csharp':
			return 'cs';

		default:
			logger.debug(`<<< Exiting normalizeHighlightLang(lang=${lang})`);
			return lang;
	}
}
