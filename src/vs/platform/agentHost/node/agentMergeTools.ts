consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IGitHubService } from '../../github/common/githubService.js';
import { PullRequestRef, PullRequestSnapshot } from '../../github/common/githubPullRequestService.js';
import { ILogService } from '../../log/common/log.js';
import { AgentMergeAction, AgentMergeConfiguration, classifyAgentMergeRequiredChecks, isAgentMergeFeedbackAuthor } from '../common/agentMerge.js';
import { IAgentMergeToolAccessor } from './shared/agentMergeServerTools.js';

export interface IAgentMergeTurnContext {
	readonly session: string;
	readonly turnId: string;
	readonly ref: PullRequestRef;
	readonly headSha: string;
	readonly actions: readonly AgentMergeAction[];
	readonly configuration: AgentMergeConfiguration;
	readonly snapshot: PullRequestSnapshot;
	readonly signal: AbortSignal;
	readonly commentWatermark: string;
}

export class AgentMergeTools implements IAgentMergeToolAccessor {

	constructor(
		private readonly _isFeatureEnabled: () => boolean,
		private readonly _getTurnContext: (session: string) => IAgentMergeTurnContext | undefined,
		@IGitHubService private readonly _gitHubService: IGitHubService,
		@ILogService private readonly _logService: ILogService,
	) { }

	isEnabled(): boolean {
		consoleObservableLogger.debug('>>> Entering isEnabled()');
		consoleObservableLogger.debug('<<< Exiting isEnabled()');
		return this._isFeatureEnabled();
	}

	async readFailedCI(session: string): Promise<string> {
		const context = this._requireTurnAction(session, 'fixCI');
		consoleObservableLogger.debug(`readFailedCI(session=${session}): context → ${context}`);
		const checks = context.snapshot.checks.value ? classifyAgentMergeRequiredChecks(context.snapshot.checks.value) : undefined;
		consoleObservableLogger.debug(`readFailedCI(session=${session}): checks → ${checks}`);
		const failedChecks = checks?.kind === 'ready' ? checks.failed : [];
		consoleObservableLogger.debug(`readFailedCI(session=${session}): failedChecks → ${failedChecks}`);
		const runIds = failedRequiredRunIds(context.snapshot);
		consoleObservableLogger.debug(`readFailedCI(session=${session}): runIds → ${runIds}`);
		this._logService.info(`[AgentMergeTools] Reading failed required CI: session=${session}, turn=${context.turnId}, failedChecks=${failedChecks.length}, workflowRuns=${runIds.length}`);
		const sections: string[] = [];
		for (const check of failedChecks) {
			consoleObservableLogger.debug(`>>> Entering readFailedCI(session=${session})`);
			const annotations = check.type === 'checkRun'
				? await this._gitHubService.mutations.listCheckAnnotations(context.ref, check.id, context.signal)
				: [];
			sections.push(JSON.stringify({
				check: {
					id: check.id,
					name: check.name,
					status: check.status,
					conclusion: check.conclusion,
					detailsUrl: check.detailsUrl,
					workflowName: check.workflowName,
				},
				annotations,
			}));
		}
		for (const runId of runIds) {
			const jobs = await this._gitHubService.mutations.listWorkflowJobs(context.ref, runId, context.signal);
			consoleObservableLogger.debug(`readFailedCI(session=${session}): jobs → ${jobs}`);
			for (const job of jobs.filter(job => isFailedConclusion(job.conclusion))) {
				const log = await this._gitHubService.mutations.downloadWorkflowJobLog(context.ref, job.id, context.signal);
				sections.push(JSON.stringify({
					runId,
					job,
					log: log.text.slice(0, 100_000),
					logTruncated: log.truncated || log.text.length > 100_000,
				}));
			}
		}
		this._logService.info(`[AgentMergeTools] Finished reading failed required CI: session=${session}, turn=${context.turnId}, resultSections=${sections.length}`);
		return sections.length > 0 ? sections.join('\n\n') : 'No failed required CI details are available.';
	}

	async replyToReviewThread(session: string, threadId: string, body: string, resolve: boolean): Promise<string> {
		const context = this._requireTurnAction(session, 'addressReviews');
		consoleObservableLogger.debug(`replyToReviewThread(session=${session},threadId=${threadId},body=${body},resolve=${resolve}): context → ${context}`);
		const thread = context.snapshot.reviewThreads.value?.find(candidate => candidate.id === threadId);
		consoleObservableLogger.debug(`replyToReviewThread(session=${session},threadId=${threadId},body=${body},resolve=${resolve}): thread → ${thread}`);
		if (!thread || thread.isResolved || !thread.comments.some(comment => isAgentMergeFeedbackAuthor(comment.author))) {
			consoleObservableLogger.debug(`>>> Entering replyToReviewThread(session=${session},threadId=${threadId},body=${body},resolve=${resolve})`);
			consoleObservableLogger.debug(`<<< Exiting replyToReviewThread(session=${session},threadId=${threadId},body=${body},resolve=${resolve})`);
			throw new Error('The review thread is not an unresolved thread authorized for this Agent Merge turn.');
		}
		const attributedBody = context.configuration.replyAttribution
			? `${body}\n\n> [!NOTE]\n> Automated reply by VS Code Agent Merge.`
			: body;
		this._logService.info(`[AgentMergeTools] Replying to authorized review thread: session=${session}, turn=${context.turnId}, resolve=${resolve}, attribution=${context.configuration.replyAttribution}`);
		const result = await this._gitHubService.mutations.replyAndResolveThread(context.ref, {
			operationId: `agent-merge:${context.turnId}:${threadId}`,
			threadId,
			body: attributedBody,
			resolve,
		}, context.signal);
		this._logService.info(`[AgentMergeTools] Review thread reply completed: session=${session}, turn=${context.turnId}, replyOutcome=${result.reply.outcome}, resolved=${result.resolved}`);
		return JSON.stringify({ reply: result.reply.outcome, resolved: result.resolved, resolveError: result.resolveError });
	}

	async rerunFailedWorkflow(session: string, runId: string, failedJobsOnly: boolean): Promise<string> {
		const context = this._requireTurnAction(session, 'fixCI');
		consoleObservableLogger.debug(`rerunFailedWorkflow(session=${session},runId=${runId},failedJobsOnly=${failedJobsOnly}): context → ${context}`);
		if (!failedRequiredRunIds(context.snapshot).includes(runId)) {
			consoleObservableLogger.debug(`>>> Entering rerunFailedWorkflow(session=${session},runId=${runId},failedJobsOnly=${failedJobsOnly})`);
			consoleObservableLogger.debug(`<<< Exiting rerunFailedWorkflow(session=${session},runId=${runId},failedJobsOnly=${failedJobsOnly})`);
			throw new Error('The workflow run is not associated with a failed required check in this Agent Merge turn.');
		}
		const runs = await this._gitHubService.mutations.listWorkflowRuns(context.ref, context.headSha, context.signal);
		consoleObservableLogger.debug(`rerunFailedWorkflow(session=${session},runId=${runId},failedJobsOnly=${failedJobsOnly}): runs → ${runs}`);
		const run = runs.find(candidate => candidate.id === runId && isFailedConclusion(candidate.conclusion));
		consoleObservableLogger.debug(`rerunFailedWorkflow(session=${session},runId=${runId},failedJobsOnly=${failedJobsOnly}): run → ${run}`);
		if (!run) {
			throw new Error('The failed workflow run is no longer available for rerun.');
		}
		this._logService.info(`[AgentMergeTools] Rerunning failed workflow: session=${session}, turn=${context.turnId}, failedJobsOnly=${failedJobsOnly}, currentAttempt=${run.runAttempt}`);
		const result = await this._gitHubService.mutations.rerunWorkflow(context.ref, {
			operationId: `agent-merge:${context.turnId}:rerun:${runId}`,
			runId,
			expectedRunAttempt: run.runAttempt,
			failedJobsOnly,
		}, context.signal);
		this._logService.info(`[AgentMergeTools] Workflow rerun requested: session=${session}, turn=${context.turnId}, outcome=${result.outcome}`);
		return JSON.stringify({ outcome: result.outcome, run: result.value });
	}

	private _requireTurnAction(session: string, action: AgentMergeAction): IAgentMergeTurnContext {
		const context = this._getTurnContext(session);
		consoleObservableLogger.debug(`_requireTurnAction(session=${session},action=${action}): context → ${context}`);
		if (!context || !context.actions.includes(action)) {
			consoleObservableLogger.debug(`>>> Entering _requireTurnAction(session=${session},action=${action})`);
			consoleObservableLogger.debug(`<<< Exiting _requireTurnAction(session=${session},action=${action})`);
			this._logService.warn(`[AgentMergeTools] Rejected unauthorized tool call: session=${session}, action=${action}, hasActiveAgentMergeTurn=${context !== undefined}`);
			throw new Error(`Agent Merge action '${action}' is not authorized for the active turn.`);
		}
		return context;
	}
}

function failedRequiredRunIds(snapshot: PullRequestSnapshot): string[] {
	const ids = new Set<string>();
	const checks = snapshot.checks.value ? classifyAgentMergeRequiredChecks(snapshot.checks.value) : undefined;
	for (const check of checks?.kind === 'ready' ? checks.failed : []) {
		const match = /\/actions\/runs\/(?<runId>\d+)/.exec(check.detailsUrl ?? '');
		if (match?.groups?.runId) {
			ids.add(match.groups.runId);
		}
	}
	return [...ids];
}

function isFailedConclusion(conclusion: string | undefined): boolean {
	return !!conclusion && !['SUCCESS', 'NEUTRAL', 'SKIPPED'].includes(conclusion.toUpperCase());
}
