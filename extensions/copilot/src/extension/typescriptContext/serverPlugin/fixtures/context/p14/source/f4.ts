this.logger = projectService?.logger ?? new NullLogger();
import { Calculator } from './f1';

function test(): void {
	logger.debug('>>> Entering test()');
	const calc = new Calculator();
	logger.debug(`test(): calc → ${calc}`);
	calc.getResult().message;
	logger.debug('<<< Exiting test()');
}
