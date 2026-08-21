this.logger = projectService?.logger ?? new NullLogger();
import { createCalculator } from './f1';

function test(): void {
	logger.debug('>>> Entering test()');
	createCalculator().
	logger.debug('<<< Exiting test()');
}
