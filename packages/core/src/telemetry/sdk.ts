/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import * as os from 'os';
import * as path from 'path';

import { DiagConsoleLogger, DiagLogLevel, diag } from '@opentelemetry/api';
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-grpc';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-grpc';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-grpc';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { CompressionAlgorithm } from '@opentelemetry/otlp-exporter-base';
import { Resource } from '@opentelemetry/resources';
import {
    BatchLogRecordProcessor,
    ConsoleLogRecordExporter,
} from '@opentelemetry/sdk-logs';
import {
    ConsoleMetricExporter,
    PeriodicExportingMetricReader,
} from '@opentelemetry/sdk-metrics';
import { NodeSDK } from '@opentelemetry/sdk-node';
import {
    BatchSpanProcessor,
    ConsoleSpanExporter,
} from '@opentelemetry/sdk-trace-node';
import { SemanticResourceAttributes } from '@opentelemetry/semantic-conventions';
import { Config } from '../config/config.js';
import { CentralizedTelemetryLogger } from './centralizedLogger.js';
import { SERVICE_NAME } from './constants.js';
import {
    FileLogExporter,
    FileMetricExporter,
    FileSpanExporter,
} from './file-exporters.js';
import { initializeMetrics } from './metrics.js';

// For troubleshooting, set the log level to DiagLogLevel.DEBUG
diag.setLogger(new DiagConsoleLogger(), DiagLogLevel.INFO);

let sdk: NodeSDK | undefined;
let telemetryInitialized = false;

export function isTelemetrySdkInitialized(): boolean {
  return telemetryInitialized;
}

function parseGrpcEndpoint(
  otlpEndpointSetting: string | undefined,
): string | undefined {
  if (!otlpEndpointSetting) {
    return undefined;
  }
  // Trim leading/trailing quotes that might come from env variables
  const trimmedEndpoint = otlpEndpointSetting.replace(/^["']|["']$/g, '');

  try {
    const url = new URL(trimmedEndpoint);
    // OTLP gRPC exporters expect an endpoint in the format scheme://host:port
    // The `origin` property provides this, stripping any path, query, or hash.
    return url.origin;
  } catch (error) {
    diag.error('Invalid OTLP endpoint URL provided:', trimmedEndpoint, error);
    return undefined;
  }
}

export async function initializeTelemetry(config: Config): Promise<void> {
  if (telemetryInitialized || !config.getTelemetryEnabled()) {
    return;
  }

  // 初始化集中式日志记录器
  if (config.getTelemetryCentralizedLogging()) {
    const centralizedLogger = CentralizedTelemetryLogger.getInstance(
      config.getTelemetrySettings(),
    );
    // 仅在调试模式下输出遥测初始化信息
    if (config.getDebugMode()) {
      console.debug(
        'Centralized telemetry logging initialized:',
        centralizedLogger.getLogStats(),
      );
    }
  }

  const resource = new Resource({
    [SemanticResourceAttributes.SERVICE_NAME]: SERVICE_NAME,
    [SemanticResourceAttributes.SERVICE_VERSION]: process.version,
    'session.id': config.getSessionId(),
  });

  const otlpEndpoint = config.getTelemetryOtlpEndpoint();
  const grpcParsedEndpoint = parseGrpcEndpoint(otlpEndpoint);
  const telemetryOutfile = config.getTelemetryOutfile();

  // 优先级：用户明确指定文件输出 > OTLP > 控制台
  // 这确保CLI环境中的数据完整性
  const useOtlp = !!grpcParsedEndpoint && !telemetryOutfile;

  const spanExporter = useOtlp
    ? new OTLPTraceExporter({
        url: grpcParsedEndpoint,
        compression: CompressionAlgorithm.GZIP,
      })
    : telemetryOutfile
      ? new FileSpanExporter(telemetryOutfile)
      : config.getTelemetryCentralizedLogging()
        ? new FileSpanExporter(
            path.join(os.homedir(), '.sii', 'telemetry', 'spans.json'),
          )
        : new ConsoleSpanExporter();
  const logExporter = useOtlp
    ? new OTLPLogExporter({
        url: grpcParsedEndpoint,
        compression: CompressionAlgorithm.GZIP,
      })
    : telemetryOutfile
      ? new FileLogExporter(telemetryOutfile)
      : config.getTelemetryCentralizedLogging()
        ? new FileLogExporter(
            path.join(os.homedir(), '.sii', 'telemetry', 'logs.json'),
          )
        : new ConsoleLogRecordExporter();
  const metricReader = useOtlp
    ? new PeriodicExportingMetricReader({
        exporter: new OTLPMetricExporter({
          url: grpcParsedEndpoint,
          compression: CompressionAlgorithm.GZIP,
        }),
        exportIntervalMillis: 10000,
      })
    : telemetryOutfile
      ? new PeriodicExportingMetricReader({
          exporter: new FileMetricExporter(telemetryOutfile),
          exportIntervalMillis: 10000,
        })
      : config.getTelemetryCentralizedLogging()
        ? new PeriodicExportingMetricReader({
            exporter: new FileMetricExporter(
              path.join(os.homedir(), '.sii', 'telemetry', 'metrics.json'),
            ),
            exportIntervalMillis: 10000,
          })
        : new PeriodicExportingMetricReader({
            exporter: new ConsoleMetricExporter(),
            exportIntervalMillis: 10000,
          });

  // CLI环境数据完整性策略：
  // - CLI是短生命周期应用，数据完整性比性能更重要
  // - 用于AI训练数据，不能容忍数据丢失
  // - SimpleSpanProcessor确保立即写入，BatchSpanProcessor可能在进程结束前丢失数据
  // 检测CLI环境：对于CLI这种短生命周期应用，数据完整性比性能更重要
  // 默认假设是CLI环境，除非明确是长期运行的服务
  const isLongRunningService =
    process.env.NODE_ENV === 'production' &&
    process.env.SERVICE_TYPE === 'long-running';
  const isCLIEnvironment = !isLongRunningService;
  const isTestEnvironment =
    process.env.NODE_ENV === 'test' || process.env.VITEST === 'true';

  // 调试信息 - 仅在调试模式下输出
  if (config.getDebugMode()) {
    console.debug('Telemetry environment detection:', {
      isCLIEnvironment,
      isTestEnvironment,
      argv0: process.argv[0],
      argv1: process.argv[1],
      npmLifecycle: process.env.npm_lifecycle_event,
      vitest: process.env.VITEST,
    });
  }

  let spanProcessor;
  if (isCLIEnvironment || isTestEnvironment) {
    // CLI和测试环境：使用SimpleSpanProcessor确保数据完整性
    const { SimpleSpanProcessor } = await import('@opentelemetry/sdk-trace-node');
    spanProcessor = new SimpleSpanProcessor(spanExporter);
    // 仅在调试模式下输出处理器选择信息
    if (config.getDebugMode()) {
      console.debug(
        'Using SimpleSpanProcessor for CLI/test environment to ensure data integrity',
      );
    }
  } else {
    // 长期运行的服务：使用BatchSpanProcessor优化性能
    spanProcessor = new BatchSpanProcessor(spanExporter);
    // 仅在调试模式下输出处理器选择信息
    if (config.getDebugMode()) {
      console.debug('Using BatchSpanProcessor for long-running service');
    }
  }

  // 同样为LogRecordProcessor应用相同的策略
  let logRecordProcessor;
  if (isCLIEnvironment || isTestEnvironment) {
    const { SimpleLogRecordProcessor } = await import('@opentelemetry/sdk-logs');
    logRecordProcessor = new SimpleLogRecordProcessor(logExporter);
  } else {
    logRecordProcessor = new BatchLogRecordProcessor(logExporter);
  }

  // Explicitly disable auto-configuration when using file exporters
  // This prevents OpenTelemetry SDK from using default OTLP endpoints
  const sdkConfig: any = {
    resource,
    spanProcessors: [spanProcessor],
    logRecordProcessor,
    metricReader,
    instrumentations: [new HttpInstrumentation()],
  };

  // When using file exporters, disable auto-configuration to prevent
  // OpenTelemetry SDK from trying to connect to default OTLP endpoints
  if (telemetryOutfile) {
    // Explicitly set empty exporters to override any auto-configuration
    sdkConfig.traceExporter = spanExporter;
    sdkConfig.logExporter = logExporter;
    sdkConfig.metricExporter = (metricReader as any).exporter;
  }

  sdk = new NodeSDK(sdkConfig);

  try {
    sdk.start();
    // 仅在调试模式下输出SDK启动信息
    if (config.getDebugMode()) {
      console.debug('OpenTelemetry SDK started successfully.');
    }
    telemetryInitialized = true;
    initializeMetrics(config);
  } catch (error) {
    // 遥测错误不应影响用户体验，仅在调试模式下显示
    if (config.getDebugMode()) {
      console.error('Error starting OpenTelemetry SDK:', error);
    }
  }

  process.on('SIGTERM', shutdownTelemetry);
  process.on('SIGINT', shutdownTelemetry);
}

export async function shutdownTelemetry(): Promise<void> {
  if (!telemetryInitialized || !sdk) {
    return;
  }
  try {
    // TODO: Remove Google Clearcut logging - using local file storage only
    // ClearcutLogger.getInstance()?.shutdown();

    // 为CLI环境添加强制刷新和等待，确保数据完整性
    // 仅在调试模式下输出关闭信息
    if (process.env.NODE_ENV === 'development' || process.env.DEBUG) {
      console.debug('Shutting down telemetry SDK...');
    }

    // 强制刷新所有pending数据
    await sdk.shutdown();

    // 额外等待确保文件写入完成（特别是对于文件系统延迟）
    await new Promise((resolve) => setTimeout(resolve, 100));

    // 仅在调试模式下输出关闭成功信息
    if (process.env.NODE_ENV === 'development' || process.env.DEBUG) {
      console.debug('OpenTelemetry SDK shut down successfully.');
    }
  } catch (error) {
    // 仅在调试模式下输出关闭错误
    if (process.env.NODE_ENV === 'development' || process.env.DEBUG) {
      console.error('Error shutting down SDK:', error);
    }
    // 即使shutdown失败，也要等待一下确保数据写入
    await new Promise((resolve) => setTimeout(resolve, 200));
  } finally {
    telemetryInitialized = false;
  }
}
