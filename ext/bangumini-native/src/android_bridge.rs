#![cfg(target_os = "android")]

use nsh::jni::{
    JNIEnv,
    objects::{JClass, JObject, JString, JValue},
};

const BRIDGE_CLASS_DOT: &str = "com.bangumini.nsh.BanguminiAndroidBridge";

fn app_context() -> JObject<'static> {
    // SAFETY: NSH registers the global application Context before module code runs.
    unsafe { JObject::from_raw(ndk_context::android_context().context().cast()) }
}

fn take_java_exception(env: &mut JNIEnv<'_>, fallback: &str) -> String {
    if matches!(env.exception_check(), Ok(true)) {
        let detail = env
            .exception_occurred()
            .ok()
            .and_then(|ex| {
                let _ = env.exception_clear();
                let msg_obj = env
                    .call_method(&ex, "toString", "()Ljava/lang/String;", &[])
                    .ok()?
                    .l()
                    .ok()?;
                if msg_obj.is_null() {
                    return None;
                }
                let jstr = JString::from(msg_obj);
                env.get_string(&jstr).ok().map(|s| s.into())
            })
            .unwrap_or_else(|| fallback.to_owned());
        detail
    } else {
        fallback.to_owned()
    }
}

fn load_bridge_class<'a>(env: &mut JNIEnv<'a>) -> Result<JClass<'a>, String> {
    let ctx = app_context();
    let loader = env
        .call_method(&ctx, "getClassLoader", "()Ljava/lang/ClassLoader;", &[])
        .map_err(|e| take_java_exception(env, &format!("getClassLoader failed: {e}")))?
        .l()
        .map_err(|e| format!("classLoader object failed: {e}"))?;
    let name = env
        .new_string(BRIDGE_CLASS_DOT)
        .map_err(|e| format!("new_string failed: {e}"))?;
    let cls_obj = env
        .call_method(
            &loader,
            "loadClass",
            "(Ljava/lang/String;)Ljava/lang/Class;",
            &[JValue::Object(&name)],
        )
        .map_err(|e| take_java_exception(env, &format!("loadClass {BRIDGE_CLASS_DOT} failed: {e}")))?
        .l()
        .map_err(|e| format!("loadClass result failed: {e}"))?;
    Ok(JClass::from(cls_obj))
}

pub fn secure_set(key: &str, value: &str) -> Result<(), String> {
    nsh::with_env(|env| -> nsh::jni::errors::Result<Result<(), String>> {
        let cls = match load_bridge_class(env) {
            Ok(c) => c,
            Err(err) => return Ok(Err(err)),
        };
        let ctx = app_context();
        let j_key = env.new_string(key)?;
        let j_val = env.new_string(value)?;
        let call = env.call_static_method(
            cls,
            "secureSet",
            "(Landroid/content/Context;Ljava/lang/String;Ljava/lang/String;)V",
            &[
                JValue::Object(&ctx),
                JValue::Object(&j_key),
                JValue::Object(&j_val),
            ],
        );
        match call {
            Ok(_) => Ok(Ok(())),
            Err(e) => Ok(Err(take_java_exception(env, &format!("secureSet failed: {e}")))),
        }
    })
    .map_err(|e| format!("JNI attach failed: {e}"))?
}

pub fn secure_get(key: &str) -> Result<Option<String>, String> {
    nsh::with_env(|env| -> nsh::jni::errors::Result<Result<Option<String>, String>> {
        let cls = match load_bridge_class(env) {
            Ok(c) => c,
            Err(err) => return Ok(Err(err)),
        };
        let ctx = app_context();
        let j_key = env.new_string(key)?;
        let call = env.call_static_method(
            cls,
            "secureGet",
            "(Landroid/content/Context;Ljava/lang/String;)Ljava/lang/String;",
            &[JValue::Object(&ctx), JValue::Object(&j_key)],
        );
        match call {
            Ok(val) => {
                let obj = val.l()?;
                if obj.is_null() {
                    Ok(Ok(None))
                } else {
                    let jstr = JString::from(obj);
                    let rust_str: String = env.get_string(&jstr)?.into();
                    Ok(Ok(Some(rust_str)))
                }
            }
            Err(e) => Ok(Err(take_java_exception(env, &format!("secureGet failed: {e}")))),
        }
    })
    .map_err(|e| format!("JNI attach failed: {e}"))?
}

pub fn secure_delete(key: &str) -> Result<(), String> {
    nsh::with_env(|env| -> nsh::jni::errors::Result<Result<(), String>> {
        let cls = match load_bridge_class(env) {
            Ok(c) => c,
            Err(err) => return Ok(Err(err)),
        };
        let ctx = app_context();
        let j_key = env.new_string(key)?;
        let call = env.call_static_method(
            cls,
            "secureDelete",
            "(Landroid/content/Context;Ljava/lang/String;)V",
            &[JValue::Object(&ctx), JValue::Object(&j_key)],
        );
        match call {
            Ok(_) => Ok(Ok(())),
            Err(e) => Ok(Err(take_java_exception(env, &format!("secureDelete failed: {e}")))),
        }
    })
    .map_err(|e| format!("JNI attach failed: {e}"))?
}

pub fn save_image_bytes(
    image_bytes: &[u8],
    mime_type: &str,
    album_name: &str,
) -> Result<String, String> {
    nsh::with_env(|env| -> nsh::jni::errors::Result<Result<String, String>> {
        let cls = match load_bridge_class(env) {
            Ok(c) => c,
            Err(err) => return Ok(Err(err)),
        };
        let ctx = app_context();
        let j_bytes = env.byte_array_from_slice(image_bytes)?;
        let j_mime = env.new_string(mime_type)?;
        let j_album = env.new_string(album_name)?;
        let j_bytes_obj = JObject::from(j_bytes);
        let call = env.call_static_method(
            cls,
            "saveImageBytesToGallery",
            "(Landroid/content/Context;[BLjava/lang/String;Ljava/lang/String;)Ljava/lang/String;",
            &[
                JValue::Object(&ctx),
                JValue::Object(&j_bytes_obj),
                JValue::Object(&j_mime),
                JValue::Object(&j_album),
            ],
        );
        match call {
            Ok(val) => {
                let obj = val.l()?;
                let jstr = JString::from(obj);
                let uri: String = env.get_string(&jstr)?.into();
                Ok(Ok(uri))
            }
            Err(e) => Ok(Err(take_java_exception(
                env,
                &format!("saveImageBytesToGallery failed: {e}"),
            ))),
        }
    })
    .map_err(|e| format!("JNI attach failed: {e}"))?
}
