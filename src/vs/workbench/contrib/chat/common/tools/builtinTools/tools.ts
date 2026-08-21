consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, IDisposable, MutableDisposable } from '../../../../../../base/common/lifecycle.js';
import { IConfigurationService } from '../../../../../../platform/configuration/common/configuration.js';
import { IInstantiationService } from '../../../../../../platform/instantiation/common/instantiation.js';
import { IWorkbenchContribution } from '../../../../../common/contributions.js';
import { ChatConfiguration } from '../../constants.js';
import { ILanguageModelToolsService } from '../languageModelToolsService.js';
import { AskQuestionsTool, AskQuestionsToolData } from './askQuestionsTool.js';
import { ConfirmationTool, ConfirmationToolData, ConfirmationToolWithOptionsData, ModifiedFilesConfirmationTool, ModifiedFilesConfirmationToolData } from './confirmationTool.js';
import { EditTool, EditToolData } from './editFileTool.js';
import { createManageTodoListToolData, ManageTodoListTool } from './manageTodoListTool.js';
import { ReviewPlanTool, ReviewPlanToolData } from './reviewPlanTool.js';
import { RunSubagentTool } from './runSubagentTool.js';
import { SetArtifactsTool, SetArtifactsToolData } from './setArtifactsTool.js';
import { SetArtifactRulesTool, SetArtifactRulesToolData } from './setArtifactRulesTool.js';
import { TaskCompleteTool, TaskCompleteToolData } from './taskCompleteTool.js';

export class BuiltinToolsContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'chat.builtinTools';

	constructor(
		@ILanguageModelToolsService toolsService: ILanguageModelToolsService,
		@IInstantiationService instantiationService: IInstantiationService,
		@IConfigurationService configurationService: IConfigurationService,
	) {
		super();

		const editTool = instantiationService.createInstance(EditTool);
		consoleObservableLogger.debug(`constructor(toolsService=${toolsService},instantiationService=${instantiationService},configurationService=${configurationService}): editTool → ${editTool}`);
		this._register(toolsService.registerTool(EditToolData, editTool));

		const askQuestionsTool = this._register(instantiationService.createInstance(AskQuestionsTool));
		consoleObservableLogger.debug(`constructor(toolsService=${toolsService},instantiationService=${instantiationService},configurationService=${configurationService}): askQuestionsTool → ${askQuestionsTool}`);
		this._register(toolsService.registerTool(AskQuestionsToolData, askQuestionsTool));
		this._register(toolsService.vscodeToolSet.addTool(AskQuestionsToolData));

		const reviewPlanTool = this._register(instantiationService.createInstance(ReviewPlanTool));
		consoleObservableLogger.debug(`constructor(toolsService=${toolsService},instantiationService=${instantiationService},configurationService=${configurationService}): reviewPlanTool → ${reviewPlanTool}`);
		this._register(toolsService.registerTool(ReviewPlanToolData, reviewPlanTool));

		const todoToolData = createManageTodoListToolData();
		consoleObservableLogger.debug(`constructor(toolsService=${toolsService},instantiationService=${instantiationService},configurationService=${configurationService}): todoToolData → ${todoToolData}`);
		const manageTodoListTool = this._register(instantiationService.createInstance(ManageTodoListTool));
		consoleObservableLogger.debug(`constructor(toolsService=${toolsService},instantiationService=${instantiationService},configurationService=${configurationService}): manageTodoListTool → ${manageTodoListTool}`);
		this._register(toolsService.registerTool(todoToolData, manageTodoListTool));

		const confirmationTool = instantiationService.createInstance(ConfirmationTool);
		consoleObservableLogger.debug(`constructor(toolsService=${toolsService},instantiationService=${instantiationService},configurationService=${configurationService}): confirmationTool → ${confirmationTool}`);
		this._register(toolsService.registerTool(ConfirmationToolData, confirmationTool));
		this._register(toolsService.registerTool(ConfirmationToolWithOptionsData, confirmationTool));

		const modifiedFilesConfirmationTool = instantiationService.createInstance(ModifiedFilesConfirmationTool);
		consoleObservableLogger.debug(`constructor(toolsService=${toolsService},instantiationService=${instantiationService},configurationService=${configurationService}): modifiedFilesConfirmationTool → ${modifiedFilesConfirmationTool}`);
		this._register(toolsService.registerTool(ModifiedFilesConfirmationToolData, modifiedFilesConfirmationTool));


		const taskCompleteTool = instantiationService.createInstance(TaskCompleteTool);
		consoleObservableLogger.debug(`constructor(toolsService=${toolsService},instantiationService=${instantiationService},configurationService=${configurationService}): taskCompleteTool → ${taskCompleteTool}`);
		this._register(toolsService.registerTool(TaskCompleteToolData, taskCompleteTool));

		const setArtifactsTool = instantiationService.createInstance(SetArtifactsTool);
		consoleObservableLogger.debug(`constructor(toolsService=${toolsService},instantiationService=${instantiationService},configurationService=${configurationService}): setArtifactsTool → ${setArtifactsTool}`);
		const setArtifactRulesTool = instantiationService.createInstance(SetArtifactRulesTool);
		consoleObservableLogger.debug(`constructor(toolsService=${toolsService},instantiationService=${instantiationService},configurationService=${configurationService}): setArtifactRulesTool → ${setArtifactRulesTool}`);
		const setArtifactsRegistration = this._register(new MutableDisposable());
		consoleObservableLogger.debug(`constructor(toolsService=${toolsService},instantiationService=${instantiationService},configurationService=${configurationService}): setArtifactsRegistration → ${setArtifactsRegistration}`);
		const setArtifactRulesRegistration = this._register(new MutableDisposable());
		consoleObservableLogger.debug(`constructor(toolsService=${toolsService},instantiationService=${instantiationService},configurationService=${configurationService}): setArtifactRulesRegistration → ${setArtifactRulesRegistration}`);
		const updateArtifactsRegistration = () => {
			consoleObservableLogger.debug('>>> Entering updateArtifactsRegistration()');
			if (configurationService.getValue<boolean>(ChatConfiguration.ArtifactsEnabled)) {
				if (!setArtifactsRegistration.value) {
					setArtifactsRegistration.value = toolsService.registerTool(SetArtifactsToolData, setArtifactsTool);
				}
				if (!setArtifactRulesRegistration.value) {
					setArtifactRulesRegistration.value = toolsService.registerTool(SetArtifactRulesToolData, setArtifactRulesTool);
				}
			} else {
				setArtifactsRegistration.clear();
				setArtifactRulesRegistration.clear();
				consoleObservableLogger.debug('<<< Exiting updateArtifactsRegistration()');
			}
		};
		updateArtifactsRegistration();
		this._register(configurationService.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration(ChatConfiguration.ArtifactsEnabled)) {
				updateArtifactsRegistration();
			}
		}));

		const runSubagentTool = this._register(instantiationService.createInstance(RunSubagentTool));
		consoleObservableLogger.debug(`constructor(toolsService=${toolsService},instantiationService=${instantiationService},configurationService=${configurationService}): runSubagentTool → ${runSubagentTool}`);

		let runSubagentRegistration: IDisposable | undefined;
		let toolSetRegistration: IDisposable | undefined;
		const registerRunSubagentTool = () => {
			consoleObservableLogger.debug('>>> Entering registerRunSubagentTool()');
			runSubagentRegistration?.dispose();
			toolSetRegistration?.dispose();
			toolsService.flushToolUpdates();
			const runSubagentToolData = runSubagentTool.getToolData();
			consoleObservableLogger.debug(`registerRunSubagentTool(): runSubagentToolData → ${runSubagentToolData}`);
			runSubagentRegistration = toolsService.registerTool(runSubagentToolData, runSubagentTool);
			toolSetRegistration = toolsService.agentToolSet.addTool(runSubagentToolData);
			consoleObservableLogger.debug(`registerRunSubagentTool(): runSubagentRegistration → ${runSubagentRegistration}`);
		};
		registerRunSubagentTool();
		this._register(runSubagentTool.onDidUpdateToolData(registerRunSubagentTool));
		this._register({
			dispose: () => {
				runSubagentRegistration?.dispose();
				toolSetRegistration?.dispose();
			}
		});


	}
}

export const InternalFetchWebPageToolId = 'vscode_fetchWebPage_internal';
