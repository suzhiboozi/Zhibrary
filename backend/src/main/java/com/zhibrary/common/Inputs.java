package com.zhibrary.common;
import java.math.BigDecimal;
import java.util.Map;
public final class Inputs {
 private Inputs() {}
 public static String text(Map<String,String> input,String key){String value=input.get(key);if(value==null||value.isBlank())throw new IllegalArgumentException(key+" is required.");return value.trim();}
 public static long id(Map<String,String> input,String key){try{long value=Long.parseLong(text(input,key));if(value>0)return value;}catch(NumberFormatException ignored){}throw new IllegalArgumentException("A valid "+key+" is required.");}
 public static BigDecimal money(Map<String,String> input,String key){try{return new BigDecimal(text(input,key));}catch(NumberFormatException e){throw new IllegalArgumentException("A valid "+key+" is required.");}}
}
