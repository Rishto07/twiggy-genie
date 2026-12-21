export class CommerceError extends Error {
  constructor(
    public code: string,
    public status: number,
    message: string,
    public details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "CommerceError";
  }
}

export const notFound = (code: string, message: string, details?: Record<string, unknown>) =>
  new CommerceError(code, 404, message, details);
export const conflict = (code: string, message: string, details?: Record<string, unknown>) =>
  new CommerceError(code, 409, message, details);
export const unprocessable = (code: string, message: string, details?: Record<string, unknown>) =>
  new CommerceError(code, 422, message, details);
