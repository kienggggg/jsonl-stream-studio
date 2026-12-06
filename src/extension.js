'use strict';

const vscode = require('vscode');
const { LicenseManager } = require('./core/licenseManager');
const { JsonlEditorProvider } = require('./editor/jsonlEditorProvider');
const polarConfig = require('./config/polarConfig');

/**
 * Activates JSONL Stream Studio in VS Code.
 * @param {vscode.ExtensionContext} context
 */
function activate(context) {
  const licenseManager = new LicenseManager({
    provider: polarConfig.PROVIDER || 'gumroad',
    gumroadProductIds: polarConfig.GUMROAD_PRODUCT_IDS || [],
    organizationId: polarConfig.ORGANIZATION_ID,
    storage: {
      getSecret: (k) => context.secrets.get(k),
      setSecret: (k, v) => context.secrets.store(k, v),
      deleteSecret: (k) => context.secrets.delete(k),
      getState: (k) => context.globalState.get(k),
      setState: (k, v) => context.globalState.update(k, v)
    }
  });

  const provider = new JsonlEditorProvider(context, licenseManager);

  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider('jsonlStreamStudio.viewer', provider, {
      webviewOptions: { retainContextWhenHidden: true }
    }),
    vscode.commands.registerCommand('jsonlStreamStudio.openFile', async (uri) => {
      let target = uri;
      if (!target) {
        const picked = await vscode.window.showOpenDialog({
          canSelectMany: false,
          filters: { 'JSONL / NDJSON': ['jsonl', 'ndjson', 'log'] }
        });
        if (!picked || !picked[0]) return;
        target = picked[0];
      }
      await vscode.commands.executeCommand('vscode.openWith', target, 'jsonlStreamStudio.viewer');
    }),
    vscode.commands.registerCommand('jsonlStreamStudio.openActiveAsStream', async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) {
        await vscode.commands.executeCommand('jsonlStreamStudio.openFile');
        return;
      }
      await vscode.commands.executeCommand('vscode.openWith', editor.document.uri, 'jsonlStreamStudio.viewer');
    }),
    vscode.commands.registerCommand('jsonlStreamStudio.compareFiles', async (uri) => {
      await provider.openComparePanel(uri);
    }),
    vscode.commands.registerCommand('jsonlStreamStudio.activateLicense', async () => {
      const key = await vscode.window.showInputBox({
        prompt: 'Enter your Polar.sh License Key for JSONL Stream Studio Pro',
        ignoreFocusOut: true,
        password: false
      });
      if (!key) return;
      const res = await licenseManager.activate(key);
      if (res.active) {
        vscode.window.showInformationMessage(`JSONL Stream Studio Pro activated (${res.displayKey}).`);
      } else {
        vscode.window.showErrorMessage(res.reason);
      }
    }),
    vscode.commands.registerCommand('jsonlStreamStudio.licenseStatus', async () => {
      const st = await licenseManager.getStatus();
      const action = st.active ? 'OK' : 'Get Pro';
      const picked = await vscode.window.showInformationMessage(
        `JSONL Stream Studio: ${st.mode.toUpperCase()} (${st.reason})`,
        action
      );
      if (picked === 'Get Pro') {
        await vscode.env.openExternal(vscode.Uri.parse(polarConfig.CHECKOUT_MONTHLY_URL));
      }
    })
  );
}

function deactivate() {}

module.exports = { activate, deactivate };
