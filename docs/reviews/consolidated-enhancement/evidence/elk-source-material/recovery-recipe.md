# Rebuilding the optional Worker after a cache reset

The first clean attempts with the documented patch stopped during Xtext/MELK generation. Xtext could not resolve `org.eclipse.elk.alg.disco.options.CompactionStrategy` from the staged Java source. The enum in the staged directory matched the verified source archive byte for byte. A newly resolved Java Guava dependency also selected a newer release. The reconstruction constrains both Java Guava and Guava GWT to the previously reviewed 33.3.0-jre coordinates.

The rebuild compiles the unchanged enum ahead of MELK generation and puts its class on Xtext's classpath. Java and GWT still compile the unmodified ELK sources through their normal Gradle tasks. The GWT compiler classpath contains only the normal wrapper inputs and dependencies. The generated Worker matched the published digest `0b27266047bd20476d4edff701d5c111b9c2f7c398e0bd69d5b0e5a7fd4bc6e1` and contained 1,634,903 bytes over 6,490 lines.

Follow the archive, version and patch steps in [the source offer](../SOURCE-OFFER.md). Use absolute paths for the variables below. `ELK_SOURCE` is the unpacked Eclipse ELK Java source, `ELKJS_SOURCE` is the patched wrapper source, `NOTICE_BUILD` is this directory, `GRADLE` is the Gradle 8.10 executable and `JAVA_HOME` is the unpacked Azul JDK. Set `TMPDIR` and `GRADLE_USER_HOME` to writable paths and ensure sufficient memory for the upstream 2 GiB GWT heap. A development proxy can use the system Java CA store where applicable.

```sh
export JAVA_TOOL_OPTIONS="-Djava.io.tmpdir=$TMPDIR"
common_jar="$TMPDIR/org.eclipse.elk.alg.common-0.12.2.jar"
curl --fail --location --output "$common_jar" \
  https://repo.maven.apache.org/maven2/org/eclipse/elk/org.eclipse.elk.alg.common/0.12.2/org.eclipse.elk.alg.common-0.12.2.jar
printf '%s  %s\n' 0a8066c6e0e4befa6e79b1a80f93d9f43a6eb33df642a8afa59997044769150c "$common_jar" \
  | sha256sum -c -
bootstrap="$TMPDIR/xtext-bootstrap-classes"
mkdir -p "$bootstrap"
"$JAVA_HOME/bin/javac" --release 11 -proc:none -cp "$common_jar" -d "$bootstrap" \
  "$ELK_SOURCE/plugins/org.eclipse.elk.alg.disco/src/org/eclipse/elk/alg/disco/options/CompactionStrategy.java"
printf '%s  %s\n' 4a18cab57ff637a4961798b6d0d83b2e1b08b895d45130213e6581dcbc6ed847 \
  "$bootstrap/org/eclipse/elk/alg/disco/options/CompactionStrategy.class" | sha256sum -c -

cd "$ELKJS_SOURCE"
cp "$NOTICE_BUILD/gradle.lockfile" .
cp "$NOTICE_BUILD/verification-metadata.xml" gradle/
"$GRADLE" --offline --no-daemon --max-workers=2 -Dorg.gradle.jvmargs=-Xmx768m \
  -I "$NOTICE_BUILD/known-guava.init.gradle" -I "$NOTICE_BUILD/xtext-bootstrap.init.gradle" \
  -I "$NOTICE_BUILD/lock-dependencies.gradle" \
  -PdiscoBootstrapPath="$bootstrap" -PelkRepo="$ELK_SOURCE" copyMinified
printf '%s  %s\n' 0b27266047bd20476d4edff701d5c111b9c2f7c398e0bd69d5b0e5a7fd4bc6e1 \
  build/js/elk-worker.min.js | sha256sum -c -
```

The Maven JAR resolves the enum's Java import during the separate compile. The bootstrap output contains the enum class only. The checksums above identify the build-time additions in this recovery. Repository approvals and distribution review remain separate from the recovered output.
