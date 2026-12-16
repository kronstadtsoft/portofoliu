import { workerLog } from '@portfolio/shared'

const SERVICE_NAME = 'portfolio-backup'

const log = workerLog(SERVICE_NAME)

export { log, SERVICE_NAME }
