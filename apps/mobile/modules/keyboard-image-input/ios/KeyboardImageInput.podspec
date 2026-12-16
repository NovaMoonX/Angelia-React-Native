Pod::Spec.new do |s|
  s.name           = 'KeyboardImageInput'
  s.version        = '1.0.0'
  s.summary        = 'Lets a TextInput receive images and GIFs from the keyboard and the clipboard.'
  s.description    = 'Angelia local Expo module: keyboard GIFs, stickers and pasted images become files the app can attach.'
  s.license        = 'UNLICENSED'
  s.author         = 'Angelia'
  s.homepage       = 'https://github.com/NovaMoonX/angelia-react-native'
  s.platforms      = {
    :ios => '15.1'
  }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/NovaMoonX/angelia-react-native.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = "**/*.{h,m,swift}"
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
