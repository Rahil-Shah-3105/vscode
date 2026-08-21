consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { protocol } from 'electron';
import { IDisposable } from '../../../base/common/lifecycle.js';
import { AppResourcePath, COI, FileAccess, Schemas } from '../../../base/common/network.js';
import { URI } from '../../../base/common/uri.js';
import { IFileService } from '../../files/common/files.js';


export class WebviewProtocolProvider implements IDisposable {

	private static validWebviewFilePaths = new Map<string, { readonly mime: string }>([
		['/index.html', { mime: 'text/html' }],
		['/fake.html', { mime: 'text/html' }],
		['/service-worker.js', { mime: 'application/javascript' }],
	]);

	constructor(
		@IFileService private readonly _fileService: IFileService
	) {
		// Register the protocol for loading webview html
		const webviewHandler = this.handleWebviewRequest.bind(this);
		protocol.handle(Schemas.vscodeWebview, webviewHandler);
		consoleObservableLogger.debug(`constructor(_fileService=${_fileService}): webviewHandler → ${webviewHandler}`);
	}

	dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		protocol.unhandle(Schemas.vscodeWebview);
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	private async handleWebviewRequest(request: GlobalRequest): Promise<GlobalResponse> {
		try {
			const uri = URI.parse(request.url);
			consoleObservableLogger.debug(`handleWebviewRequest(request=${request}): uri → ${uri}`);
			const entry = WebviewProtocolProvider.validWebviewFilePaths.get(uri.path);
			if (entry) {
				consoleObservableLogger.debug(`>>> Entering handleWebviewRequest(request=${request})`);
				const relativeResourcePath: AppResourcePath = `vs/workbench/contrib/webview/browser/pre${uri.path}`;
				const url = FileAccess.asFileUri(relativeResourcePath);
				consoleObservableLogger.debug(`handleWebviewRequest(request=${request}): url → ${url}`);

				const content = await this._fileService.readFile(url);
				return new Response(content.value.buffer as ArrayBufferView<ArrayBuffer>, {
					headers: {
						'Content-Type': entry.mime,
						...COI.getHeadersFromQuery(request.url),
						'Cross-Origin-Resource-Policy': 'cross-origin',
					}
				});
			} else {
				consoleObservableLogger.debug(`handleWebviewRequest(request=${request}): content → ${content}`);
				return new Response(null, { status: 403 });
			}
		} catch {
			// noop
		}
		return new Response(null, { status: 500 });
	}
}
