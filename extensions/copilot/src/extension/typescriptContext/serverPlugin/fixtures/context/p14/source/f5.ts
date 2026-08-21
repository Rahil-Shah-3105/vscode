this.logger = projectService?.logger ?? new NullLogger();
import { Calculator } from './f1';

function test(): void {
	logger.debug('>>> Entering test()');
	const calcs = [new Calculator(), new Calculator()];
	logger.debug(`test(): calcs → ${calcs}`);
	calcs[0].getResult();
	logger.debug('<<< Exiting test()');
}
