export type LogTag = "GRPC" | "SIGNAL" | "SAFE-MODE" | "PLAN" | "CORRIDOR" | "DEMO" | "HTTP";

// One line per event: [TAG] time service message
export function createLogger(service: string) {
  return (tag: LogTag, message: string) => {
    const time = new Date().toISOString().slice(11, 23);
    console.log(`${`[${tag}]`.padEnd(11)} ${time} ${service.padEnd(14)} ${message}`);
  };
}

export type Logger = ReturnType<typeof createLogger>;
