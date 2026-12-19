export type ErrorCode =
  | 'validation'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'too_large'
  | 'rate_limited'
  | 'unavailable'
  | 'image_unavailable'
  | 'internal';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export const notFound = (what = 'Không tìm thấy dữ liệu') => new ApiError(404, 'not_found', what);
export const badRequest = (msg: string) => new ApiError(400, 'validation', msg);
export const unauthorized = (msg = 'Bạn cần đăng nhập lại') => new ApiError(401, 'unauthorized', msg);

export function errorBody(code: ErrorCode, message: string) {
  return { error: { code, message } };
}
