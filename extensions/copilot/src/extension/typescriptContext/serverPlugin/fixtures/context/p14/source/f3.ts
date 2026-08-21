this.logger = projectService?.logger ?? new NullLogger();
import { Calculator } from './f1';

function test(): void {
	logger.debug('>>> Entering test()');
	const calc = new Calculator(10);
	logger.debug(`test(): calc → ${calc}`);
	calc.add(5).getResult();
	logger.debug('<<< Exiting test()');
}
