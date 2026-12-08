import * as vscode from "vscode"
import { describeFailure } from "../../api/errors"
import { getBackplanes, setCurrentBackplane } from "../../api/platformClient"

/**
 * Shows in the status bar which backplane Studio talks to; a click lists
 * the backplanes in the settings and makes the chosen one current. The
 * switch is a write to the setting, so everything that follows a change
 * of backplane follows the switch too.
 */
export class BackplaneSwitcher implements vscode.Disposable {
  private readonly item: vscode.StatusBarItem
  private readonly command: vscode.Disposable

  constructor() {
    this.item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 101)
    this.item.name = "Aurelion Backplane"
    this.item.command = "aurelion.switchBackplane"
    this.command = vscode.commands.registerCommand("aurelion.switchBackplane", () => this.pick())
    this.update()
    this.item.show()
  }

  /** Re-reads the setting; called when it changes. */
  update(): void {
    try {
      const { current } = getBackplanes()
      this.item.text = `$(server-environment) ${current.name}`
      this.item.tooltip = `Aurelion backplane: ${current.url}\nClick to switch.`
      this.item.backgroundColor = undefined
    } catch (e) {
      this.item.text = "$(error) backplane"
      this.item.tooltip = describeFailure(e)
      this.item.backgroundColor = new vscode.ThemeColor("statusBarItem.errorBackground")
    }
  }

  private async pick(): Promise<void> {
    let backplanes: ReturnType<typeof getBackplanes>
    try {
      backplanes = getBackplanes()
    } catch (e) {
      void vscode.window.showErrorMessage(describeFailure(e))
      return
    }
    const chosen = await vscode.window.showQuickPick(
      backplanes.all.map((b) => ({
        label: b.name,
        description: b.url,
        picked: b.name === backplanes.current.name,
        iconPath: new vscode.ThemeIcon(b.name === backplanes.current.name ? "check" : "blank"),
      })),
      { title: "Aurelion backplane", placeHolder: "The backplane Studio talks to" },
    )
    if (chosen && chosen.label !== backplanes.current.name) {
      await setCurrentBackplane(chosen.label)
    }
  }

  dispose(): void {
    this.command.dispose()
    this.item.dispose()
  }
}
