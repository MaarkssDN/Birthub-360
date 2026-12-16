# Regras ProGuard/R8 do app (release: minifyEnabled + shrinkResources).
# Plugins Capacitor/AndroidX trazem consumer rules próprias; aqui ficam só
# as regras do app. Não adicionar -keep amplo sem evidência de quebra em
# build release testado em dispositivo/emulador.
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile
