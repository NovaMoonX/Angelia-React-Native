import UIKit
import ImageIO
import ObjectiveC

/// What one paste produced, handed back to the module to report to JS.
struct PastedImagesResult {
  var images: [[String: Any]] = []
  var tooLargeCount = 0
  var failedCount = 0
}

/// Takes images (and GIFs) pasted into a text input and hands them back as files, so the app can
/// attach them. iOS keyboards don't use Android's Commit Content API: a keyboard GIF is copied to the
/// clipboard and pasted, and a plain text field only accepts text, so the Paste menu stays hidden
/// (or does nothing) for an image. This sets the field's paste configuration to accept images and
/// takes the image items in `transform`; items that are text carry on as usual.
///
/// UIKit's text view only offers Paste for text-like content, whatever its paste configuration says:
/// an image alone on the clipboard (copied from Photos, say) shows no Paste. So `install` also
/// patches `canPerformAction(_:withSender:)` and `paste(_:)` on the field's class, for the fields
/// installed on only (see `UIView.kii_canPerformAction`).
final class ImagePasteDelegate: NSObject, UITextPasteDelegate {
  /// Image types we take, best first. GIF first so an animated GIF isn't taken as a still frame.
  private static let imageTypes: [(identifier: String, mimeType: String, fileExtension: String)] = [
    ("com.compuserve.gif", "image/gif", "gif"),
    ("public.png", "image/png", "png"),
    ("org.webmproject.webp", "image/webp", "webp"),
    ("public.jpeg", "image/jpeg", "jpg"),
    ("public.heic", "image/heic", "heic"),
  ]
  private static let directoryName = "keyboard-images"
  private static var associatedKey: UInt8 = 0

  private let maxBytes: Int
  private let onResult: (PastedImagesResult) -> Void

  init(maxBytes: Int, onResult: @escaping (PastedImagesResult) -> Void) {
    self.maxBytes = maxBytes
    self.onResult = onResult
    super.init()
  }

  // MARK: Installing

  /// The first text view or text field inside `root` (React Native's TextInput wraps one).
  static func findTextInput(in root: UIView) -> UIView? {
    var queue: [UIView] = [root]
    while !queue.isEmpty {
      let view = queue.removeFirst()
      if view is UITextView || view is UITextField {
        return view
      }
      queue.append(contentsOf: view.subviews)
    }
    return nil
  }

  /// Makes `input` accept pasted images and report them to `delegate`. Safe to call again: it
  /// replaces the earlier delegate (the field only holds its paste delegate weakly, so the
  /// delegate is kept alive on the field itself).
  static func install(_ delegate: ImagePasteDelegate, on input: UIView) {
    if let textView = input as? UITextView {
      textView.pasteConfiguration = configuration(adding: textView.pasteConfiguration)
      textView.pasteDelegate = delegate
    } else if let textField = input as? UITextField {
      textField.pasteConfiguration = configuration(adding: textField.pasteConfiguration)
      textField.pasteDelegate = delegate
    } else {
      return
    }
    objc_setAssociatedObject(input, &associatedKey, delegate, .OBJC_ASSOCIATION_RETAIN_NONATOMIC)
    patchPasteActions(on: type(of: input))
  }

  /// The delegate installed on `view`, or nil for any field this module isn't attached to.
  static func installedDelegate(on view: UIView) -> ImagePasteDelegate? {
    return objc_getAssociatedObject(view, &associatedKey) as? ImagePasteDelegate
  }

  private static var patchedClasses: [AnyClass] = []

  /// Swaps in `kii_canPerformAction` and `kii_paste` on the text field's own class, once. The
  /// replacements do nothing different unless `installedDelegate(on:)` finds a delegate on the field,
  /// so every other text input in the app behaves exactly as before. A class whose superclass is
  /// already patched is left alone (patching it again would call itself).
  private static func patchPasteActions(on fieldClass: AnyClass) {
    var current: AnyClass? = fieldClass
    while let cls = current {
      if patchedClasses.contains(where: { $0 === cls }) {
        return
      }
      current = class_getSuperclass(cls)
    }
    let pairs: [(original: Selector, replacement: Selector)] = [
      (#selector(UIResponder.canPerformAction(_:withSender:)), #selector(UIView.kii_canPerformAction(_:withSender:))),
      (#selector(UIResponder.paste(_:)), #selector(UIView.kii_paste(_:))),
    ]
    for pair in pairs {
      guard
        let originalMethod = class_getInstanceMethod(fieldClass, pair.original),
        let replacementMethod = class_getInstanceMethod(UIView.self, pair.replacement)
      else {
        return
      }
      // The class gets its own copy of the original first, so the swap never touches a superclass.
      class_addMethod(
        fieldClass,
        pair.original,
        method_getImplementation(originalMethod),
        method_getTypeEncoding(originalMethod)
      )
      class_addMethod(
        fieldClass,
        pair.replacement,
        method_getImplementation(replacementMethod),
        method_getTypeEncoding(replacementMethod)
      )
      guard
        let own = class_getInstanceMethod(fieldClass, pair.original),
        let replacement = class_getInstanceMethod(fieldClass, pair.replacement)
      else {
        return
      }
      method_exchangeImplementations(own, replacement)
    }
    patchedClasses.append(fieldClass)
  }

  /// Whether the clipboard holds an image and no text: the case the text view won't offer Paste for.
  static var clipboardHasOnlyImages: Bool {
    let pasteboard = UIPasteboard.general
    return pasteboard.hasImages && !pasteboard.hasStrings
  }

  /// Pastes the clipboard's images (the same path as a paste the text view hands to `transform`).
  /// False when the clipboard has no image item, so the normal paste should run.
  func pasteImagesFromClipboard() -> Bool {
    let providers = UIPasteboard.general.itemProviders.filter {
      $0.canLoadObject(ofClass: UIImage.self) && !$0.hasItemConformingToTypeIdentifier("public.text")
    }
    for provider in providers {
      load(provider)
    }
    return !providers.isEmpty
  }

  /// What the field already accepts (rich text, say) plus images. Only a field with no paste
  /// configuration of its own gets plain text as the base, so a pasteboard that offers only RTF or
  /// HTML keeps pasting as before.
  private static func configuration(adding existing: UIPasteConfiguration?) -> UIPasteConfiguration {
    let configuration: UIPasteConfiguration
    if let existing = existing {
      configuration = UIPasteConfiguration(acceptableTypeIdentifiers: existing.acceptableTypeIdentifiers)
    } else {
      configuration = UIPasteConfiguration(forAccepting: NSString.self)
    }
    configuration.addTypeIdentifiers(forAccepting: UIImage.self)
    return configuration
  }

  // MARK: UITextPasteDelegate

  func textPasteConfigurationSupporting(
    _ textPasteConfigurationSupporting: UITextPasteConfigurationSupporting,
    transform item: UITextPasteItem
  ) {
    let provider = item.itemProvider
    // Anything with text in it (a copied web image often carries its link too) pastes as text.
    let hasImage = provider.canLoadObject(ofClass: UIImage.self)
    if provider.hasItemConformingToTypeIdentifier("public.text") || !hasImage {
      item.setDefaultResult()
      return
    }
    item.setNoResult()
    load(provider)
  }

  // MARK: Loading

  private func load(_ provider: NSItemProvider) {
    if let match = Self.imageTypes.first(where: { provider.hasItemConformingToTypeIdentifier($0.identifier) }) {
      provider.loadDataRepresentation(forTypeIdentifier: match.identifier) { [weak self] data, _ in
        self?.finish(data: data, mimeType: match.mimeType, fileExtension: match.fileExtension)
      }
      return
    }
    // Another image type (TIFF, say): re-encode it as PNG, which keeps transparency.
    provider.loadObject(ofClass: UIImage.self) { [weak self] object, _ in
      let data = (object as? UIImage)?.pngData()
      self?.finish(data: data, mimeType: "image/png", fileExtension: "png")
    }
  }

  private func finish(data: Data?, mimeType: String, fileExtension: String) {
    var result = PastedImagesResult()
    if let data = data, !data.isEmpty {
      if data.count >= maxBytes {
        result.tooLargeCount = 1
      } else if let image = Self.writeToCache(data, mimeType: mimeType, fileExtension: fileExtension) {
        result.images = [image]
      } else {
        result.failedCount = 1
      }
    } else {
      result.failedCount = 1
    }
    DispatchQueue.main.async { [onResult] in
      onResult(result)
    }
  }

  private static func writeToCache(_ data: Data, mimeType: String, fileExtension: String) -> [String: Any]? {
    guard let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first else {
      return nil
    }
    let directory = caches.appendingPathComponent(directoryName, isDirectory: true)
    do {
      try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
      let file = directory.appendingPathComponent("\(UUID().uuidString).\(fileExtension)")
      try data.write(to: file, options: .atomic)
      var width = 0
      var height = 0
      if let source = CGImageSourceCreateWithData(data as CFData, nil),
        let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
      {
        width = properties[kCGImagePropertyPixelWidth] as? Int ?? 0
        height = properties[kCGImagePropertyPixelHeight] as? Int ?? 0
      }
      return [
        "uri": file.absoluteString,
        "mimeType": mimeType,
        "width": width,
        "height": height,
        "size": Double(data.count),
      ]
    } catch {
      return nil
    }
  }

  /// Removes files from earlier sessions (the composer keeps its own copies only while the app runs).
  static func deleteStaleFiles(olderThan age: TimeInterval = 3 * 24 * 60 * 60) {
    guard let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first else {
      return
    }
    let directory = caches.appendingPathComponent(directoryName, isDirectory: true)
    let keys: [URLResourceKey] = [.contentModificationDateKey]
    let files = (try? FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: keys)) ?? []
    let cutoff = Date().addingTimeInterval(-age)
    for file in files {
      let modified = (try? file.resourceValues(forKeys: Set(keys)))?.contentModificationDate
      if let modified = modified, modified < cutoff {
        try? FileManager.default.removeItem(at: file)
      }
    }
  }
}

extension UIView {
  // These two are swapped with `canPerformAction(_:withSender:)` and `paste(_:)` on the class of each
  // text field the module attaches to (`ImagePasteDelegate.patchPasteActions`), so inside them
  // `kii_...` is the original. Not for any other view: nothing calls them by these names.

  @objc(kii_canPerformAction:withSender:)
  func kii_canPerformAction(_ action: Selector, withSender sender: Any?) -> Bool {
    let allowed = kii_canPerformAction(action, withSender: sender)
    if !allowed,
      action == #selector(UIResponder.paste(_:)),
      ImagePasteDelegate.installedDelegate(on: self) != nil,
      ImagePasteDelegate.clipboardHasOnlyImages
    {
      return true
    }
    return allowed
  }

  @objc(kii_paste:)
  func kii_paste(_ sender: Any?) {
    if let delegate = ImagePasteDelegate.installedDelegate(on: self),
      ImagePasteDelegate.clipboardHasOnlyImages,
      delegate.pasteImagesFromClipboard()
    {
      return
    }
    kii_paste(sender)
  }
}
