// Normalized API error categories. Every error has a stable `code`, a
// user-safe `userMessage` (no stack traces, URLs with secrets, or bodies), and
// optional technical `details` that are redacted by the logger before storage.

export class ApiError extends Error {
  constructor(code, userMessage, details = {}) {
    super(userMessage);
    this.name = "ApiError";
    this.code = code;
    this.userMessage = userMessage;
    this.details = details;
  }
}

export class NetworkError extends ApiError {
  constructor(details) {
    super("network", "Could not reach the server. Check your connection and try again.", details);
    this.name = "NetworkError";
  }
}
export class TimeoutError extends ApiError {
  constructor(details) {
    super("timeout", "The request took too long and was cancelled.", details);
    this.name = "TimeoutError";
  }
}
export class AbortedError extends ApiError {
  constructor(details) {
    super("aborted", "The request was cancelled.", details);
    this.name = "AbortedError";
  }
}
export class HttpError extends ApiError {
  constructor(status, details) {
    super("http", `The server responded with an error (${status}).`, { ...details, status });
    this.name = "HttpError";
    this.status = status;
  }
}
export class ParseError extends ApiError {
  constructor(details) {
    super("parse", "The server sent a response that could not be read.", details);
    this.name = "ParseError";
  }
}
export class ValidationError extends ApiError {
  constructor(userMessage, details) {
    super("validation", userMessage, details);
    this.name = "ValidationError";
  }
}
export class PermissionError extends ApiError {
  constructor(userMessage = "Permission is needed to contact this server.", details) {
    super("permission", userMessage, details);
    this.name = "PermissionError";
  }
}
export class AuthenticationError extends ApiError {
  constructor(userMessage = "Sign-in is required or has expired.", details) {
    super("authentication", userMessage, details);
    this.name = "AuthenticationError";
  }
}
