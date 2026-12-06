Pod::Spec.new do |s|
  s.name = 'HoldHaptics'
  s.version = '1.0.0'
  s.summary = 'WordStockt hold-to-play feedback'
  s.description = s.summary
  s.license = { :type => 'MIT' }
  s.author = 'Spatie'
  s.homepage = 'https://wordstockt.com'
  s.source = { :git => 'https://github.com/spatie/wordstockt-app.git' }
  s.platforms = { :ios => '16.4' }
  s.swift_version = '5.9'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
