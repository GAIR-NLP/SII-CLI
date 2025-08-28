/**
 * 功能管理器 - 支持插件化功能架构
 */

import * as vscode from 'vscode';
import { IFeature, IFeatureManager } from './file-watcher/types';

export class FeatureManager implements IFeatureManager {
  private features = new Map<string, IFeature>();
  private disposables: vscode.Disposable[] = [];

  constructor(
    private readonly logger: (message: string) => void,
    private readonly context: vscode.ExtensionContext
  ) {}

  registerFeature(feature: IFeature): void {
    if (this.features.has(feature.id)) {
      throw new Error(`Feature ${feature.id} is already registered`);
    }

    this.logger(`Registering feature: ${feature.name} (${feature.id})`);
    this.features.set(feature.id, feature);
  }

  unregisterFeature(featureId: string): void {
    const feature = this.features.get(featureId);
    if (!feature) {
      this.logger(`Feature ${featureId} not found for unregistration`);
      return;
    }

    this.logger(`Unregistering feature: ${feature.name} (${featureId})`);
    
    if (feature.isActive) {
      feature.deactivate().catch(error => {
        this.logger(`Error deactivating feature ${featureId}: ${error}`);
      });
    }

    this.features.delete(featureId);
  }

  getFeature<T extends IFeature>(featureId: string): T | undefined {
    return this.features.get(featureId) as T | undefined;
  }

  getAllFeatures(): IFeature[] {
    return Array.from(this.features.values());
  }

  async activateFeature(featureId: string): Promise<void> {
    const feature = this.features.get(featureId);
    if (!feature) {
      throw new Error(`Feature ${featureId} not found`);
    }

    if (feature.isActive) {
      this.logger(`Feature ${featureId} is already active`);
      return;
    }

    this.logger(`Activating feature: ${feature.name} (${featureId})`);
    await feature.activate(this.context);
  }

  async deactivateFeature(featureId: string): Promise<void> {
    const feature = this.features.get(featureId);
    if (!feature) {
      throw new Error(`Feature ${featureId} not found`);
    }

    if (!feature.isActive) {
      this.logger(`Feature ${featureId} is already inactive`);
      return;
    }

    this.logger(`Deactivating feature: ${feature.name} (${featureId})`);
    await feature.deactivate();
  }

  async activateAllFeatures(): Promise<void> {
    this.logger(`Starting activation of ${this.features.size} features...`);
    
    const activationPromises = Array.from(this.features.entries()).map(
      async ([featureId, feature]) => {
        try {
          this.logger(`Checking feature: ${feature.name} (${featureId}), isActive: ${feature.isActive}`);
          if (!feature.isActive) {
            this.logger(`Activating feature: ${feature.name}...`);
            await feature.activate(this.context);
            this.logger(`Successfully activated feature: ${feature.name}`);
          } else {
            this.logger(`Feature ${feature.name} already active, skipping`);
          }
        } catch (error) {
          this.logger(`Failed to activate feature ${featureId}: ${error}`);
          console.error(`Failed to activate feature ${featureId}:`, error);
          // 继续激活其他功能，不因为一个功能失败而停止
        }
      }
    );

    await Promise.allSettled(activationPromises);
    this.logger('Feature activation process completed');
  }

  async deactivateAllFeatures(): Promise<void> {
    const deactivationPromises = Array.from(this.features.entries()).map(
      async ([featureId, feature]) => {
        try {
          if (feature.isActive) {
            await feature.deactivate();
            this.logger(`Successfully deactivated feature: ${feature.name}`);
          }
        } catch (error) {
          this.logger(`Failed to deactivate feature ${featureId}: ${error}`);
          // 继续停用其他功能
        }
      }
    );

    await Promise.allSettled(deactivationPromises);
  }

  getFeatureStatus(): Record<string, { name: string; description: string; isActive: boolean }> {
    const status: Record<string, { name: string; description: string; isActive: boolean }> = {};
    
    this.features.forEach((feature, id) => {
      status[id] = {
        name: feature.name,
        description: feature.description,
        isActive: feature.isActive
      };
    });

    return status;
  }

  /**
   * 注册命令来管理功能
   */
  registerFeatureCommands(): void {
    // 显示功能状态
    const showStatusCmd = vscode.commands.registerCommand(
      'sii-cli.features.showStatus',
      async () => {
        const status = this.getFeatureStatus();
        const items = Object.entries(status).map(([id, info]) => ({
          label: info.name,
          description: info.isActive ? '$(check) Active' : '$(x) Inactive',
          detail: info.description,
          featureId: id
        }));

        const selected = await vscode.window.showQuickPick(items, {
          placeHolder: 'Select a feature to toggle',
          matchOnDescription: true,
          matchOnDetail: true
        });

        if (selected) {
          const feature = this.features.get(selected.featureId);
          if (feature) {
            try {
              if (feature.isActive) {
                await this.deactivateFeature(selected.featureId);
                vscode.window.showInformationMessage(`Deactivated: ${feature.name}`);
              } else {
                await this.activateFeature(selected.featureId);
                vscode.window.showInformationMessage(`Activated: ${feature.name}`);
              }
            } catch (error) {
              vscode.window.showErrorMessage(`Failed to toggle feature: ${error}`);
            }
          }
        }
      }
    );

    // 重新加载所有功能
    const reloadFeaturesCmd = vscode.commands.registerCommand(
      'sii-cli.features.reload',
      async () => {
        try {
          await this.deactivateAllFeatures();
          await this.activateAllFeatures();
          vscode.window.showInformationMessage('All features reloaded');
        } catch (error) {
          vscode.window.showErrorMessage(`Failed to reload features: ${error}`);
        }
      }
    );

    this.disposables.push(showStatusCmd, reloadFeaturesCmd);
  }

  dispose(): void {
    this.disposables.forEach(disposable => disposable.dispose());
    this.deactivateAllFeatures().catch(error => {
      this.logger(`Error during feature manager disposal: ${error}`);
    });
  }
}