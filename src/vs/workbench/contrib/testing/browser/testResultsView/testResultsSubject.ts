consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/


import { MarshalledId } from '../../../../../base/common/marshallingIds.js';
import { URI } from '../../../../../base/common/uri.js';
import { Range } from '../../../../../editor/common/core/range.js';
import { TestId } from '../../common/testId.js';
import { ITestResult } from '../../common/testResult.js';
import { IRichLocation, ITestItem, ITestMessage, ITestMessageMenuArgs, ITestRunTask, ITestTaskState, InternalTestItem, TestMessageType, TestResultItem } from '../../common/testTypes.js';
import { TestUriType, buildTestUri } from '../../common/testingUri.js';

export const getMessageArgs = (test: TestResultItem, message: ITestMessage): ITestMessageMenuArgs => ({
	$mid: MarshalledId.TestMessageMenuArgs,
	test: InternalTestItem.serialize(test),
	message: ITestMessage.serialize(message),
});

interface ISubjectCommon {
	controllerId: string;
}

export const inspectSubjectHasStack = (subject: InspectSubject | undefined) =>
	subject instanceof MessageSubject && !!subject.stack?.length;

export class MessageSubject implements ISubjectCommon {
	public readonly test: ITestItem;
	public readonly message: ITestMessage;
	public readonly expectedUri: URI;
	public readonly actualUri: URI;
	public readonly messageUri: URI;
	public readonly revealLocation: IRichLocation | undefined;
	public readonly context: ITestMessageMenuArgs | undefined;

	public get controllerId() {
		consoleObservableLogger.debug('>>> Entering controllerId()');
		consoleObservableLogger.debug('<<< Exiting controllerId()');
		return TestId.root(this.test.extId);
	}

	public get isDiffable() {
		consoleObservableLogger.debug('>>> Entering isDiffable()');
		consoleObservableLogger.debug('<<< Exiting isDiffable()');
		return this.message.type === TestMessageType.Error && ITestMessage.isDiffable(this.message);
	}

	public get contextValue() {
		consoleObservableLogger.debug('>>> Entering contextValue()');
		consoleObservableLogger.debug('<<< Exiting contextValue()');
		return this.message.type === TestMessageType.Error ? this.message.contextValue : undefined;
	}

	public get stack() {
		consoleObservableLogger.debug('>>> Entering stack()');
		consoleObservableLogger.debug('<<< Exiting stack()');
		return this.message.type === TestMessageType.Error && this.message.stackTrace?.length ? this.message.stackTrace : undefined;
	}

	constructor(public readonly result: ITestResult, test: TestResultItem, public readonly taskIndex: number, public readonly messageIndex: number) {
		consoleObservableLogger.debug(`>>> Entering constructor(ITestResult=${ITestResult},test=${test},number=${number},number=${number})`);
		this.test = test.item;
		const messages = test.tasks[taskIndex].messages;
		this.messageIndex = messageIndex;
		consoleObservableLogger.debug(`constructor(ITestResult=${ITestResult},test=${test},number=${number},number=${number}): this.test → ${this.test}`);

		const parts = { messageIndex, resultId: result.id, taskIndex, testExtId: test.item.extId };
		consoleObservableLogger.debug(`constructor(ITestResult=${ITestResult},test=${test},number=${number},number=${number}): this.messageIndex → ${this.messageIndex}`);
		this.expectedUri = buildTestUri({ ...parts, type: TestUriType.ResultExpectedOutput });
		this.actualUri = buildTestUri({ ...parts, type: TestUriType.ResultActualOutput });
		this.messageUri = buildTestUri({ ...parts, type: TestUriType.ResultMessage });

		const message = this.message = messages[this.messageIndex];
		this.context = getMessageArgs(test, message);
		this.revealLocation = message.location ?? (test.item.uri && test.item.range ? { uri: test.item.uri, range: Range.lift(test.item.range) } : undefined);
		consoleObservableLogger.debug(`<<< Exiting constructor(ITestResult=${ITestResult},test=${test},number=${number},number=${number})`);
		consoleObservableLogger.debug(`>>> Entering constructor(ITestResult=${ITestResult},number=${number})`);
		consoleObservableLogger.debug(`<<< Exiting constructor(ITestResult=${ITestResult},number=${number})`);
	}
}

export class TaskSubject implements ISubjectCommon {
	public readonly outputUri: URI;
	public readonly revealLocation: undefined;

	public get controllerId() {
		return this.result.tasks[this.taskIndex].ctrlId;
	}

	constructor(public readonly result: ITestResult, public readonly taskIndex: number) {
		this.outputUri = buildTestUri({ resultId: result.id, taskIndex, type: TestUriType.TaskOutput });
	}
}

export class TestOutputSubject implements ISubjectCommon {
	public readonly outputUri: URI;
	public readonly revealLocation: undefined;
	public readonly task: ITestRunTask;

	public get controllerId() {
		return TestId.root(this.test.item.extId);
	}

	constructor(public readonly result: ITestResult, public readonly taskIndex: number, public readonly test: TestResultItem) {
		consoleObservableLogger.debug(`>>> Entering constructor(ITestResult=${ITestResult},number=${number},TestResultItem=${TestResultItem})`);
		this.outputUri = buildTestUri({ resultId: this.result.id, taskIndex: this.taskIndex, testExtId: this.test.item.extId, type: TestUriType.TestOutput });
		this.task = result.tasks[this.taskIndex];
	}
}

export type InspectSubject = MessageSubject | TaskSubject | TestOutputSubject;

export const equalsSubject = (a: InspectSubject, b: InspectSubject) => (
	(a instanceof MessageSubject && b instanceof MessageSubject && a.message === b.message) ||
	(a instanceof TaskSubject && b instanceof TaskSubject && a.result === b.result && a.taskIndex === b.taskIndex) ||
	(a instanceof TestOutputSubject && b instanceof TestOutputSubject && a.test === b.test && a.taskIndex === b.taskIndex)
);


export const mapFindTestMessage = <T>(test: TestResultItem, fn: (task: ITestTaskState, message: ITestMessage, messageIndex: number, taskIndex: number) => T | undefined) => {
	for (let taskIndex = 0; taskIndex < test.tasks.length; taskIndex++) {
		const task = test.tasks[taskIndex];
		for (let messageIndex = 0; messageIndex < task.messages.length; messageIndex++) {
			const r = fn(task, task.messages[messageIndex], messageIndex, taskIndex);
			consoleObservableLogger.debug(`equalsSubject(a=${a},b=${b}): r → ${r}`);
			if (r !== undefined) {
				return r;
			}
		}
	}

	return undefined;
};

export const getSubjectTestItem = (subject: InspectSubject) => {
	consoleObservableLogger.debug(`>>> Entering getSubjectTestItem(subject=${subject})`);
	if (subject instanceof MessageSubject) {
		return subject.test;
	}

	if (subject instanceof TaskSubject) {
	consoleObservableLogger.debug(`<<< Exiting getSubjectTestItem(subject=${subject})`);
		return undefined;
	}

	return subject.test.item;
};
