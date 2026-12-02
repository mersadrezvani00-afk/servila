type ErrorResponseSource = {
  error: unknown;
};

const sourceStore = globalThis as typeof globalThis & {
  __menuPilotErrorResponseSources?: WeakMap<Response, ErrorResponseSource>;
};

function sources() {
  sourceStore.__menuPilotErrorResponseSources ??= new WeakMap();
  return sourceStore.__menuPilotErrorResponseSources;
}

export function attachErrorResponseSource<TResponse extends Response>(
  response: TResponse,
  error: unknown,
) {
  sources().set(response, { error });
  return response;
}

export function consumeErrorResponseSource(response: Response) {
  const source = sources().get(response);
  sources().delete(response);
  return source;
}
