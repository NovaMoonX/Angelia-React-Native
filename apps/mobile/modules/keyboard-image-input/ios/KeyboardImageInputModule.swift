import ExpoModulesCore
import UIKit

/// Lets a React Native TextInput take images pasted from the clipboard (iOS keyboards paste GIFs
/// and stickers; they don't use Android's Commit Content API). See `ImagePasteDelegate`.
/// Same JS API as Android: `attach(viewTag, maxBytes)` and an `onImages` event.
public class KeyboardImageInputModule: Module {
  public func definition() -> ModuleDefinition {
    Name("KeyboardImageInput")

    Events("onImages")

    // Idempotent. Resolves false when the native view doesn't exist (yet) or has no text field in it.
    AsyncFunction("attach") { (viewTag: Int, maxBytes: Double) -> Bool in
      guard
        let root = self.appContext?.findView(withTag: viewTag, ofType: UIView.self),
        let input = ImagePasteDelegate.findTextInput(in: root)
      else {
        return false
      }
      let delegate = ImagePasteDelegate(maxBytes: Int(maxBytes)) { [weak self] result in
        self?.sendEvent(
          "onImages",
          [
            "viewTag": viewTag,
            "source": "paste",
            "images": result.images,
            "tooLargeCount": result.tooLargeCount,
            "failedCount": result.failedCount,
          ]
        )
      }
      ImagePasteDelegate.install(delegate, on: input)
      DispatchQueue.global(qos: .utility).async {
        ImagePasteDelegate.deleteStaleFiles()
      }
      return true
    }.runOnQueue(.main)
  }
}
