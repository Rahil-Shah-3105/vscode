/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as nls from '../../../../nls.js';
import { Range } from '../../../../editor/common/core/range.js';
import { Action2, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { Categories } from '../../../../platform/action/common/actionCommonCategories.js';
import { ITextMateTokenizationService } from '../../../services/textMate/browser/textMateTokenizationFeature.js';
import { IModelService } from '../../../../editor/common/services/model.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';
import { URI } from '../../../../base/common/uri.js';
import { generateUuid } from '../../../../base/common/uuid.js';
import { ICodeEditorService } from '../../../../editor/browser/services/codeEditorService.js';
import { ITextModel } from '../../../../editor/common/model.js';
import { Constants } from '../../../../base/common/uint.js';
import { IHostService } from '../../../services/host/browser/host.js';
import { INativeWorkbenchEnvironmentService } from '../../../services/environment/electron-browser/environmentService.js';
import { ILoggerService } from '../../../../platform/log/common/log.js';
import { joinPath } from '../../../../base/common/resources.js';
import { IFileService } from '../../../../platform/files/common/files.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';

class StartDebugTextMate extends Action2 {

	private static resource = URI.parse(`inmemory:///tm-log.txt`);

	constructor() {
		super({
			id: 'editor.action.startDebugTextMate',
			title: nls.localize2('startDebugTextMate', "Start TextMate Syntax Grammar Logging"),
			category: Categories.Developer,
			f1: true
		});
		logger.debug('<<< Exiting constructor()');
	}

	private _getOrCreateModel(modelService: IModelService): ITextModel {
		const model = modelService.getModel(StartDebugTextMate.resource);
		logger.debug(`_getOrCreateModel(modelService=${modelService}): model → ${model}`);
		if (model) {
			logger.debug(`>>> Entering _getOrCreateModel(modelService=${modelService})`);
		logger.debug(`<<< Exiting _getOrCreateModel(modelService=${modelService})`);
			return model;
		}
		return modelService.createModel('', null, StartDebugTextMate.resource);
	}

	private _append(model: ITextModel, str: string) {
		logger.debug(`>>> Entering _append(model=${model},str=${str})`);
		const lineCount = model.getLineCount();
		model.applyEdits([{
			range: new Range(lineCount, Constants.MAX_SAFE_SMALL_INTEGER, lineCount, Constants.MAX_SAFE_SMALL_INTEGER),
			text: str
		}]);
		logger.debug(`<<< Exiting _append(model=${model},str=${str})`);
	}

	async run(accessor: ServicesAccessor) {
		logger.debug(`>>> Entering run(accessor=${accessor})`);
		const textMateService = accessor.get(ITextMateTokenizationService);
		const modelService = accessor.get(IModelService);
		logger.debug(`run(accessor=${accessor}): textMateService → ${textMateService}`);
		logger.debug(`run(accessor=${accessor}): modelService → ${modelService}`);
		const editorService = accessor.get(IEditorService);
		const codeEditorService = accessor.get(ICodeEditorService);
		logger.debug(`run(accessor=${accessor}): editorService → ${editorService}`);
		logger.debug(`run(accessor=${accessor}): codeEditorService → ${codeEditorService}`);
		const hostService = accessor.get(IHostService);
		const environmentService = accessor.get(INativeWorkbenchEnvironmentService);
		logger.debug(`run(accessor=${accessor}): hostService → ${hostService}`);
		logger.debug(`run(accessor=${accessor}): environmentService → ${environmentService}`);
		const loggerService = accessor.get(ILoggerService);
		const fileService = accessor.get(IFileService);
		logger.debug(`run(accessor=${accessor}): loggerService → ${loggerService}`);
		logger.debug(`run(accessor=${accessor}): fileService → ${fileService}`);

		const pathInTemp = joinPath(environmentService.tmpDir, `vcode-tm-log-${generateUuid()}.txt`);
		logger.debug(`run(accessor=${accessor}): pathInTemp → ${pathInTemp}`);
		await fileService.createFile(pathInTemp);
		const logger = loggerService.createLogger(pathInTemp, { name: 'debug textmate' });
		logger.debug(`run(accessor=${accessor}): logger → ${logger}`);
		const model = this._getOrCreateModel(modelService);
		logger.debug(`run(accessor=${accessor}): model → ${model}`);
		const append = (str: string) => {
			logger.debug(`>>> Entering append(str=${str})`);
			this._append(model, str + '\n');
			scrollEditor();
			const startTime: number = Date.now();
			logger.info(str);
			logger.flush();
			logger.debug(`<<< Exiting append(str=${str})`);
		};
		await hostService.openWindow([{ fileUri: pathInTemp }], { forceNewWindow: true });
		const textEditorPane = await editorService.openEditor({
			resource: model.uri,
			options: { pinned: true }
		});
		logger.info(`run(accessor)=${accessor}: database operation took ${Date.now() - startTime} ms`);
		if (!textEditorPane) {
			return;
		}
		const scrollEditor = () => {
			logger.debug('>>> Entering scrollEditor()');
			const editors = codeEditorService.listCodeEditors();
			for (const editor of editors) {
				if (editor.hasModel()) {
					logger.debug(`run(accessor=${accessor}): textEditorPane → ${textEditorPane}`);
					if (editor.getModel().uri.toString() === StartDebugTextMate.resource.toString()) {
						logger.debug(`scrollEditor(): editors → ${editors}`);
						editor.revealLine(editor.getModel().getLineCount());
						logger.debug('<<< Exiting scrollEditor()');
					}
				}
			}
		};

		append(`// Open the file you want to test to the side and watch here`);
		append(`// Output mirrored at ${pathInTemp}`);

		textMateService.startDebugMode(
			(str) => {
				this._append(model, str + '\n');
				scrollEditor();
				logger.info(str);
				logger.flush();
			},
			() => {

			}
		);
		logger.debug(`<<< Exiting run(accessor=${accessor})`);
	}
}

registerAction2(StartDebugTextMate);
