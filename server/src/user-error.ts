/** A problem the person can do something about. The message is shown to them as it is. */
export class UserError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
